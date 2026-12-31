using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TavoloFlow.Api.Common;
using TavoloFlow.Api.Data;
using TavoloFlow.Api.Entities;

namespace TavoloFlow.Api.Accounts;

public sealed record RestaurantProvisioningInput(
    Guid IdempotencyKey,
    string Name,
    string Slug,
    string? Phone,
    string? Address,
    string DefaultLanguage
);

public sealed record RestaurantProvisioningResult(
    RestaurantUser Owner,
    Guid SupabaseRestaurantId,
    bool WasExisting
);

public sealed class RestaurantProvisioningService(
    ApplicationDbContext database,
    SupabaseAuthClient supabase,
    IPasswordHasher<RestaurantUser> passwordHasher
)
{
    public async Task<RestaurantProvisioningResult> ProvisionAsync(
        SupabaseAuthUser identity,
        RestaurantProvisioningInput input,
        CancellationToken cancellationToken
    )
    {
        if (identity.EmailConfirmedAt is null)
            throw new ApiException(
                StatusCodes.Status403Forbidden,
                "EMAIL_NOT_VERIFIED",
                "Verify your email address before creating a restaurant."
            );

        var name = InputRules.TrimText(input.Name, "name");
        if (name is null || name.Length is < 2 or > 120)
            throw ApiException.Validation(
                "Check the restaurant details.",
                "name",
                "Enter a restaurant name between 2 and 120 characters."
            );

        var slug = InputRules.TrimText(input.Slug, "slug")?.ToLowerInvariant();
        if (!InputRules.IsSlug(slug))
            throw ApiException.Validation(
                "Check the restaurant details.",
                "slug",
                "Use 3-40 lowercase letters, numbers or hyphens; do not start or end with a hyphen."
            );

        var phoneInput = InputRules.TrimText(input.Phone, "phone");
        var phone = phoneInput is null ? null : InputRules.NormalizePhone(phoneInput);
        if (phoneInput is not null && phone is null)
            throw ApiException.Validation(
                "Check the restaurant details.",
                "phone",
                "Enter a phone number with 6-15 digits."
            );

        var address = InputRules.TrimText(input.Address, "address");
        if (address?.Length > 500)
            throw ApiException.Validation(
                "Check the restaurant details.",
                "address",
                "The address can be at most 500 characters."
            );

        var language = InputRules.TrimText(input.DefaultLanguage, "defaultLanguage") ?? "ne";
        if (language is not ("ne" or "en"))
            throw ApiException.Validation(
                "Check the restaurant details.",
                "defaultLanguage",
                "Choose Nepali or English for a Nepal-based restaurant."
            );

        // Derive stable local identifiers from the idempotency key. A retry therefore targets
        // the same local records even if Supabase succeeded before the API/database timed out.
        var localRestaurantId = DeriveGuid(input.IdempotencyKey, "restaurant:" + language);
        var localUserId = DeriveGuid(input.IdempotencyKey, "owner:" + language);

        if (await database.Restaurants.AnyAsync(
            restaurant => restaurant.Slug == slug && restaurant.Id != localRestaurantId,
            cancellationToken
        ))
            throw new ApiException(
                StatusCodes.Status409Conflict,
                "RESTAURANT_SLUG_UNAVAILABLE",
                "That restaurant URL is already in use. Choose another URL."
            );

        var remote = await supabase.ProvisionRestaurantAsync(
            input.IdempotencyKey,
            identity.Id,
            localRestaurantId,
            localUserId,
            name,
            slug!,
            phone,
            address,
            cancellationToken
        );

        if (
            remote.TavoloFlowRestaurantId != localRestaurantId
            || remote.TavoloFlowUserId != localUserId
        )
            throw new ApiException(
                StatusCodes.Status502BadGateway,
                "PROVISIONING_RESPONSE_INVALID",
                "Restaurant setup could not be confirmed. Retry the same request."
            );

        await using var transaction = await database.Database.BeginTransactionAsync(
            cancellationToken
        );

        var existing = await database
            .RestaurantUsers.Include(user => user.Restaurant)
            .SingleOrDefaultAsync(
                user => user.Id == localUserId && user.RestaurantId == localRestaurantId,
                cancellationToken
            );
        if (existing is not null)
        {
            if (
                existing.Role != RestaurantUserRole.Owner
                || !existing.IsActive
                || existing.Restaurant.Name != name
                || existing.Restaurant.Slug != slug
                || existing.Restaurant.PublicPhone != phone
                || existing.Restaurant.DefaultLanguage != language
                || existing.Restaurant.OwnerContact != identity.Email
            )
                throw ProvisioningConflict();
            await transaction.CommitAsync(cancellationToken);
            return new(existing, remote.SupabaseRestaurantId, true);
        }

        var restaurantExists = await database.Restaurants.AnyAsync(
            restaurant => restaurant.Id == localRestaurantId,
            cancellationToken
        );
        if (restaurantExists)
            throw ProvisioningConflict();

        var restaurant = new Restaurant
        {
            Id = localRestaurantId,
            Name = name,
            DefaultLanguage = language,
            TimeZone = "Asia/Kathmandu",
            CurrencyCode = "NPR",
            Slug = slug,
            PublicPhone = phone,
            OwnerContact = identity.Email,
            ServiceStatus = RestaurantServiceStatus.Active,
            DineInEnabled = true,
            OnlineEnabled = false,
            OrderingEnabled = false,
        };

        var owner = new RestaurantUser
        {
            Id = localUserId,
            RestaurantId = localRestaurantId,
            Username = "sb-" + identity.Id.ToString("N"),
            PasswordHash = "",
            Role = RestaurantUserRole.Owner,
            IsActive = true,
            // Supabase has already verified the owner's password and email; no local password change is needed.
            MustChangePassword = false,
            CredentialVersion = 1,
            Restaurant = restaurant,
        };
        owner.PasswordHash = passwordHasher.HashPassword(
            owner,
            Convert.ToBase64String(RandomNumberGenerator.GetBytes(48))
        );

        database.Restaurants.Add(restaurant);
        database.RestaurantUsers.Add(owner);
        try
        {
            await database.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException error)
            when (error.InnerException is PostgresException
                { SqlState: PostgresErrorCodes.UniqueViolation }
            )
        {
            await transaction.RollbackAsync(cancellationToken);
            throw ProvisioningConflict();
        }

        return new(owner, remote.SupabaseRestaurantId, remote.WasExisting);
    }

    private static Guid DeriveGuid(Guid key, string purpose)
    {
        var input = key.ToByteArray().Concat(Encoding.UTF8.GetBytes(purpose)).ToArray();
        var bytes = SHA256.HashData(input)[..16];
        bytes[7] = (byte)((bytes[7] & 0x0F) | 0x50);
        bytes[8] = (byte)((bytes[8] & 0x3F) | 0x80);
        return new Guid(bytes);
    }

    private static ApiException ProvisioningConflict() =>
        new(
            StatusCodes.Status409Conflict,
            "RESTAURANT_SETUP_CONFLICT",
            "This restaurant setup conflicts with an existing account or URL. Sign in or choose another URL."
        );
}
