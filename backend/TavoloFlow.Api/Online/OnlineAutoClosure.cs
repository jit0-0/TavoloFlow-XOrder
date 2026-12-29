using Microsoft.EntityFrameworkCore;
using TavoloFlow.Api.Billing;
using TavoloFlow.Api.Data;
using TavoloFlow.Api.Entities;

namespace TavoloFlow.Api.Online;

public sealed class OnlineAutoClosure(
    ApplicationDbContext db,
    BillingService billing,
    TimeProvider clock,
    ILogger<OnlineAutoClosure> logger
)
{
    public async Task RunOnceAsync(CancellationToken ct)
    {
        const int batchSize = 50;
        var now = clock.GetUtcNow().UtcDateTime;
        var due = db.DiningSessions.Where(s =>
            s.Status == DiningSessionStatus.Active
            && s.Channel != SessionChannel.DineIn
            && s.Restaurant.OnlineEnabled
            && !s.Restaurant.DineInEnabled
            && s.OnlineRequest != null
            && (
                s.OnlineRequest.EstimatedAt <= now
                ||
                // Old fully cancelled bills may still be awaiting manual void.
                (
                    s.Orders.Any(o => o.Status == OrderStatus.Processed)
                    && !s
                        .Orders.SelectMany(o => o.Items)
                        .Any(i => i.Status != OrderItemStatus.Cancelled)
                )
            )
        );
        // Advance even past failures. Retry them on the next scan.
        Guid? after = null;
        while (true)
        {
            var batch = await (
                after is null ? due : due.Where(s => s.Id.CompareTo(after.Value) > 0)
            )
                .OrderBy(s => s.Id)
                .Select(s => new { s.RestaurantId, s.Id })
                .Take(batchSize)
                .ToArrayAsync(ct);
            foreach (var row in batch)
            {
                try
                {
                    await billing.AutoCloseAsync(row.RestaurantId, row.Id, ct);
                }
                catch (Exception error) when (!ct.IsCancellationRequested)
                {
                    logger.LogWarning(
                        "Auto-close failed for restaurant {RestaurantId}, session {SessionId}: {Error}.",
                        row.RestaurantId,
                        row.Id,
                        error.GetType().Name
                    );
                }
            }
            if (batch.Length < batchSize)
                return;
            after = batch[^1].Id;
        }
    }
}

public sealed class OnlineAutoClosureWorker(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<OnlineAutoClosureWorker> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5), clock);
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope
                    .ServiceProvider.GetRequiredService<OnlineAutoClosure>()
                    .RunOnceAsync(stoppingToken);
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Auto-close scan failed: {Error}.", error.GetType().Name);
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
