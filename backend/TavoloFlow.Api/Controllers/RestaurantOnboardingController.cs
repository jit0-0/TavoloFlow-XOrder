using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TavoloFlow.Api.Accounts;
using TavoloFlow.Api.Common;

namespace TavoloFlow.Api.Controllers;

[ApiController]
[Route("api/onboarding")]
public sealed class RestaurantOnboardingController(
    SupabaseAuthClient supabase,
    RestaurantProvisioningService provisioning,
    AccountRateLimiter rateLimiter,
    TimeProvider timeProvider
) : ControllerBase
{
    [AllowAnonymous]
    [HttpPost("restaurant")]
    public async Task<IActionResult> CreateRestaurant(
        CreateRestaurantRequest request,
        CancellationToken cancellationToken
    )
    {
        var identity = await supabase.GetUserAsync(request.AccessToken, cancellationToken);
        if (identity is null)
            throw new ApiException(
                StatusCodes.Status401Unauthorized,
                "INVALID_CREDENTIALS",
                "Sign in again to continue restaurant setup."
            );

        rateLimiter.EnsureLoginAllowed(
            HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            identity.Id.ToString("N")
        );

        var result = await provisioning.ProvisionAsync(
            identity,
            new RestaurantProvisioningInput(
                request.IdempotencyKey,
                request.Name,
                request.Slug,
                request.Phone,
                request.Address,
                request.DefaultLanguage
            ),
            cancellationToken
        );

        await StoreAuthentication.SignInAsync(HttpContext, result.Owner, timeProvider);
        return Ok(new
        {
            account = CurrentAccountResponse.From(result.Owner),
            supabaseRestaurantId = result.SupabaseRestaurantId,
            wasExisting = result.WasExisting,
            nextStep = "RESTAURANT_SETUP",
        });
    }
}

[System.Text.Json.Serialization.JsonUnmappedMemberHandling(
    System.Text.Json.Serialization.JsonUnmappedMemberHandling.Disallow
)]
public sealed record CreateRestaurantRequest(
    [System.ComponentModel.DataAnnotations.Required]
    [System.ComponentModel.DataAnnotations.StringLength(8192)]
        string AccessToken,
    [System.ComponentModel.DataAnnotations.Required]
        Guid IdempotencyKey,
    [System.ComponentModel.DataAnnotations.Required]
    [System.ComponentModel.DataAnnotations.StringLength(120, MinimumLength = 2)]
        string Name,
    [System.ComponentModel.DataAnnotations.Required]
    [System.ComponentModel.DataAnnotations.StringLength(40, MinimumLength = 3)]
        string Slug,
    [System.ComponentModel.DataAnnotations.StringLength(30)]
        string? Phone,
    [System.ComponentModel.DataAnnotations.StringLength(500)]
        string? Address,
    [System.ComponentModel.DataAnnotations.StringLength(2)]
        string DefaultLanguage = "ne"
);
