using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using TavoloFlow.Api.Push;

namespace TavoloFlow.Api.Tests;

public sealed class PushTargetTests(PostgreSqlFixture database) : IClassFixture<PostgreSqlFixture>
{
    [Fact]
    public async Task Order_AccountResetAndSignInExpiryAfterCleanup_SendsOnlyToValidDevice()
    {
        var cleanup = new AfterCleanup();
        using var host = new AccountTestHost(database, push: true, interceptor: cleanup);
        var shop = await OnlineTestData.SeedShopAsync(database);
        using var reset = new TestDevice();
        using var expiring = new TestDevice();
        using var valid = new TestDevice();
        await using var scope = host.Services.CreateAsyncScope();
        var staff = scope.ServiceProvider.GetRequiredService<PushSubscriptionService>();
        var now = host.Clock.GetUtcNow().UtcDateTime;
        await staff.SaveAsync(shop.Staff, now.AddDays(1), reset.Body(), default);
        await staff.SaveAsync(shop.Owner, now.AddMinutes(1), expiring.Body(), default);
        await staff.SaveAsync(shop.Owner, now.AddDays(1), valid.Body(), default);
        cleanup.Once = async () =>
        {
            await using var db = database.CreateContext();
            await db
                .RestaurantUsers.Where(u => u.Id == shop.Staff.Id)
                .ExecuteUpdateAsync(set =>
                    set.SetProperty(u => u.CredentialVersion, u => u.CredentialVersion + 1)
                );
            host.Clock.Advance(TimeSpan.FromMinutes(1));
        };

        var queue = host.Services.GetRequiredService<PushQueue>();
        queue.Enqueue(new(shop.RestaurantId, 1, now.AddMinutes(10)));
        // The second batch starts only after the first one has finished.
        queue.Enqueue(new(shop.RestaurantId, 2, now.AddMinutes(10)));
        var requests = await host.PushService.WaitForAsync(2);
        Assert.Equal(1, valid.Read(requests[0]).GetProperty("number").GetInt32());
        Assert.Equal(2, valid.Read(requests[1]).GetProperty("number").GetInt32());
    }

    [Fact]
    public async Task Reminder_AccountResetAndSignInExpiryAfterCleanup_SendsOnlyToValidDevice()
    {
        var cleanup = new AfterCleanup();
        using var host = new AccountTestHost(database, push: true, interceptor: cleanup);
        var first = await PlatformAccountTests.SeedAsync(database);
        var second = await PlatformAccountTests.SeedAsync(database);
        using var reset = new TestDevice();
        using var expiring = new TestDevice();
        using var valid = new TestDevice();
        await using var scope = host.Services.CreateAsyncScope();
        var platform = scope.ServiceProvider.GetRequiredService<PlatformPushDevices>();
        var now = host.Clock.GetUtcNow().UtcDateTime;
        await platform.SaveAsync(first, now.AddDays(1), reset.Body(), default);
        await platform.SaveAsync(second, now.AddMinutes(1), expiring.Body(), default);
        await platform.SaveAsync(second, now.AddDays(1), valid.Body(), default);
        cleanup.Once = async () =>
        {
            await using var db = database.CreateContext();
            await db
                .PlatformUsers.Where(u => u.Id == first.Id)
                .ExecuteUpdateAsync(set =>
                    set.SetProperty(u => u.CredentialVersion, u => u.CredentialVersion + 1)
                );
            host.Clock.Advance(TimeSpan.FromMinutes(1));
        };

        await platform.SendReminderAsync(3, default);
        var push = Assert.Single(host.PushService.Requests);
        Assert.Equal(3, valid.Read(push).GetProperty("count").GetInt32());
    }

    // Commit the change on a separate connection after DELETE and before the recipient SELECT.
    private sealed class AfterCleanup : DbCommandInterceptor
    {
        public Func<Task>? Once { get; set; }

        public override async ValueTask<int> NonQueryExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            int result,
            CancellationToken ct = default
        )
        {
            if (
                Once is { } change
                && command.CommandText.Contains("push_subscriptions", StringComparison.Ordinal)
            )
            {
                Once = null;
                await change();
            }
            return result;
        }
    }
}
