using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TavoloFlow.Api.Accounts;
using TavoloFlow.Api.Common;
using TavoloFlow.Api.Data;
using TavoloFlow.Api.Entities;
using TavoloFlow.Api.Push;

namespace TavoloFlow.Api.Controllers;

[ApiController]
[Route("api/auth")]
[Authorize(Policy = StoreAuthentication.AccountPolicy)]
public sealed class AuthController(
    AccountService accounts,
    CurrentAccount current,
    IAntiforgery antiforgery,
    AccountRateLimiter rateLimiter,
    TimeProvider timeProvider,
    PushSubscriptionService push,
    SupabaseAuthClient supabase,
    ApplicationDbContext database,
    IHostEnvironment environment
) : ControllerBase
{
    [AllowAnonymous]
    [HttpGet("csrf")]
    public IActionResult Csrf() =>
        Ok(new { token = antiforgery.GetAndStoreTokens(HttpContext).RequestToken });

    [AllowAnonymous]
    [HttpPost("login")]
    public async Task<IActionResult> Login(
        LoginRequest request,
        CancellationToken cancellationToken
    )
    {
        // Username/password authentication is retained only for local development and tests.
        // Production restaurant sign-in must pass through Supabase Auth.
        if (!environment.IsDevelopment())
            throw new ApiException(
                StatusCodes.Status410Gone,
                "LEGACY_LOGIN_DISABLED",
                "Use your restaurant email and password to sign in."
            );

        rateLimiter.EnsureLoginAllowed(
            HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            AccountInput.NormalizeUsername(request.Username)
        );

        var user =
            await accounts.AuthenticateAsync(request.Username, request.Password, cancellationToken)
            ?? throw new ApiException(
                StatusCodes.Status401Unauthorized,
                "INVALID_CREDENTIALS",
                "Wrong username or password."
            );
        await StoreAuthentication.SignInAsync(HttpContext, user, timeProvider);

        return Ok(CurrentAccountResponse.From(user));
    }

    [AllowAnonymous]
    [HttpPost("supabase-login")]
    public async Task<IActionResult> SupabaseLogin(
        SupabaseLoginRequest request,
        CancellationToken cancellationToken
    )
    {
        var identity = await supabase.GetUserAsync(request.AccessToken, cancellationToken);
        if (identity is null)
        {
            throw new ApiException(
                StatusCodes.Status401Unauthorized,
                "INVALID_CREDENTIALS",
                "The email or password is incorrect."
            );
        }

        rateLimiter.EnsureLoginAllowed(
            HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            identity.Id.ToString("N")
        );

        var memberships = await supabase.GetMembershipsAsync(identity.Id, cancellationToken);
        var eligible = new List<(SupabaseMembership Membership, RestaurantUser User)>();
        foreach (var membership in memberships)
        {
            var expectedRole = membership.Role.ToLowerInvariant() switch
            {
                "owner" => RestaurantUserRole.Owner,
                "manager" or "staff" => RestaurantUserRole.Staff,
                _ => (RestaurantUserRole?)null,
            };
            if (expectedRole is null)
                continue;

            var user = await database
                .RestaurantUsers.AsNoTracking()
                .Include(account => account.Restaurant)
                .SingleOrDefaultAsync(
                    account =>
                        account.Id == membership.TavoloFlowUserId
                        && account.RestaurantId == membership.TavoloFlowRestaurantId,
                    cancellationToken
                );
            if (user is { IsActive: true } && user.Role == expectedRole.Value)
                eligible.Add((membership, user));
        }

        if (eligible.Count == 0)
        {
            throw new ApiException(
                StatusCodes.Status403Forbidden,
                "NO_ACTIVE_RESTAURANT_MEMBERSHIP",
                "This account has no active OORDERING restaurant membership."
            );
        }

        if (request.RestaurantId is null && eligible.Count > 1)
        {
            throw new ApiException(
                StatusCodes.Status409Conflict,
                "RESTAURANT_SELECTION_REQUIRED",
                "Choose which restaurant workspace to open."
            )
            {
                Extensions = new Dictionary<string, object?>
                {
                    ["restaurants"] = eligible
                        .Select(item => new SupabaseRestaurantOption(
                            item.Membership.SupabaseRestaurantId,
                            item.User.Restaurant.Name,
                            ApiEnum.Text(item.User.Role)
                        ))
                        .ToArray(),
                },
            };
        }

        var selected = eligible.SingleOrDefault(item =>
            item.Membership.SupabaseRestaurantId == request.RestaurantId
        );
        if (selected.User is null)
        {
            if (request.RestaurantId is null && eligible.Count == 1)
                selected = eligible[0];
            else
                throw new ApiException(
                    StatusCodes.Status403Forbidden,
                    "RESTAURANT_ACCESS_DENIED",
                    "You do not have access to that restaurant."
                );
        }

        var account = selected.User;
        // Supabase has already authenticated the user's password. Retire the legacy local
        // first-login password requirement and invalidate any old local-password cookies.
        if (account.MustChangePassword)
        {
            var changed = await database
                .RestaurantUsers.Where(item =>
                    item.Id == account.Id
                    && item.RestaurantId == account.RestaurantId
                    && item.CredentialVersion == account.CredentialVersion
                    && item.IsActive
                )
                .ExecuteUpdateAsync(
                    update => update
                        .SetProperty(item => item.MustChangePassword, false)
                        .SetProperty(item => item.CredentialVersion, item => item.CredentialVersion + 1),
                    cancellationToken
                );
            if (changed != 1)
                throw new ApiException(
                    StatusCodes.Status409Conflict,
                    "CREDENTIALS_CHANGED",
                    "The account changed during sign-in. Please try again."
                );
            account.MustChangePassword = false;
            account.CredentialVersion++;
        }

        await StoreAuthentication.SignInAsync(HttpContext, account, timeProvider);
        return Ok(CurrentAccountResponse.From(account));
    }

    [HttpGet("me")]
    public IActionResult Me() => Ok(CurrentAccountResponse.From(current.RequireUser()));

    [HttpPost("change-password")]
    public async Task<IActionResult> ChangePassword(
        ChangePasswordRequest request,
        CancellationToken cancellationToken
    )
    {
        var user = current.RequireUser();
        rateLimiter.EnsurePasswordChangeAllowed(user.Id);
        AccountInput.EnsureValidNewPassword(request.NewPassword);

        var result = await accounts.ChangePasswordAsync(
            user,
            request.CurrentPassword,
            request.NewPassword,
            cancellationToken
        );
        result.EnsureChanged("Your credentials have changed. Sign in again.");
        await StoreAuthentication.SignInAsync(HttpContext, user, timeProvider);

        return Ok(CurrentAccountResponse.From(user));
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout(LogoutRequest request, CancellationToken ct)
    {
        // Revoke this device before clearing its cookie. A failed revocation leaves it signed in
        // so the caller can retry; the browser keeps its subscription for the next sign-in.
        if (request.PushEndpoint is not null)
            await push.RemoveAsync(current.RequireUser().RestaurantId, request.PushEndpoint, ct);
        await HttpContext.SignOutAsync(StoreAuthentication.Scheme);

        return NoContent();
    }
}
