using Microsoft.EntityFrameworkCore;
using TavoloFlow.Api.Data;
using TavoloFlow.Api.Entities;

namespace TavoloFlow.Api.Push;

// The only rule for which devices may still receive notifications. A device stops once its account
// is deactivated, must change its password or has a new credential version (own password change,
// OWNER or platform reset, deactivation), or once the sign-in that registered it expires.
public static class PushTargets
{
    // Eligibility can change between cleanup and the read that selects the recipients.
    internal static IQueryable<PushSubscription> Devices(
        ApplicationDbContext db,
        Guid restaurantId,
        DateTime now,
        bool eligible
    ) =>
        db.PushSubscriptions.Where(s =>
            s.RestaurantId == restaurantId
            && (
                s.User.IsActive
                && !s.User.MustChangePassword
                && s.User.CredentialVersion == s.CredentialVersion
                && s.ExpiresAt > now
            ) == eligible
        );

    public static Task<int> RemoveLapsedAsync(
        ApplicationDbContext db,
        Guid restaurantId,
        DateTime now,
        CancellationToken ct
    ) => Devices(db, restaurantId, now, eligible: false).ExecuteDeleteAsync(ct);
}
