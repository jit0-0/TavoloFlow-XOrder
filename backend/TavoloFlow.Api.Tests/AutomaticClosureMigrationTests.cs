using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using TavoloFlow.Api.Entities;

namespace TavoloFlow.Api.Tests;

public sealed class AutomaticClosureMigrationTests(PostgreSqlFixture database)
    : IClassFixture<PostgreSqlFixture>
{
    [Fact]
    public async Task OnlyOpenOnlineOnlyReservationsLoseTheKitchenStart()
    {
        await using var db = await database.CreateIsolatedContextAsync();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("20261223083236_RestaurantHolidays");
        var now = new DateTime(2026, 12, 29, 11, 0, 0, DateTimeKind.Utc);
        foreach (var mixed in new[] { true, false })
        {
            var restaurant = new Restaurant
            {
                Id = Guid.NewGuid(),
                Name = "Demo",
                DefaultLanguage = "it",
                OnlineEnabled = true,
                DineInEnabled = mixed,
                Slug = mixed ? "mixed" : "online",
            };
            db.Add(restaurant);
            foreach (var closed in new[] { true, false })
            {
                var request = OnlineTestData.Request(restaurant.Id, now, closed ? 1 : 2);
                var session = OnlineTestData.Accept(request, now, false);
                var order = session.Orders.Single();
                request.RequestedPickupAt = request.EstimatedAt;
                order.KitchenStartsAt = now.AddMinutes(10);
                if (closed)
                {
                    var item = order.Items.Single();
                    item.Status = OrderItemStatus.Ready;
                    item.ReadyAt = item.ServedAt = now.AddMinutes(15);
                    order.Status = OrderStatus.Processed;
                    order.ProcessedAt = item.ReadyAt;
                    session.Status = DiningSessionStatus.Closed;
                    session.ClosedAt = request.EstimatedAt;
                    session.CloseReason = SessionCloseReason.Paid;
                    session.ClosedTotalCents = order.TotalAmountCents;
                }
                db.AddRange(request, session);
            }
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        await migrator.MigrateAsync();
        var sessions = await db
            .DiningSessions.Include(s => s.Restaurant)
            .Include(s => s.Orders)
            .Include(s => s.OnlineRequest)
            .ToListAsync();
        Assert.Equal(4, sessions.Count);
        foreach (var session in sessions)
        {
            Assert.Equal(now.AddMinutes(20), session.OnlineRequest!.EstimatedAt);
            Assert.Equal(
                session.OnlineRequest.EstimatedAt,
                session.OnlineRequest.RequestedPickupAt
            );
            var keep =
                session.Restaurant.DineInEnabled || session.Status == DiningSessionStatus.Closed;
            Assert.Equal(keep ? now.AddMinutes(10) : null, session.Orders.Single().KitchenStartsAt);
        }
    }
}
