using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TavoloFlow.Api.Billing;
using TavoloFlow.Api.Common;
using TavoloFlow.Api.Data;
using TavoloFlow.Api.Dining;
using TavoloFlow.Api.Entities;
using TavoloFlow.Api.Kitchen;
using TavoloFlow.Api.Online;
using TavoloFlow.Api.Ordering;
using static TavoloFlow.Api.Tests.AccountTestHost;

namespace TavoloFlow.Api.Tests;

// Staff decisions on online requests, and accepted online sessions in the kitchen, pass, bill and history.
public sealed class OnlineStaffTests(PostgreSqlFixture database) : IClassFixture<PostgreSqlFixture>
{
    // Monday 16 November 2026, 12:00 in Rome (CET, UTC+1), inside the shop's 11:00-15:00 slot.
    private static readonly DateTimeOffset MondayNoon = new(2026, 11, 16, 11, 0, 0, TimeSpan.Zero);
    private static readonly DateTime Noon = MondayNoon.UtcDateTime;

    [Fact]
    public async Task Pending_ListsOnlyWaitingRequests_OldestFirst()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var other = await OnlineTestData.SeedShopAsync(database);
        await using (var db = database.CreateContext())
        {
            var later = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-2), 4);
            var earlier = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-5), 3);
            var expired = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-10), 2);
            var rejected = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-1), 5);
            rejected.RejectedAt = Noon.AddSeconds(-30);
            var accepted = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-1), 6);
            db.Add(OnlineTestData.Accept(accepted, Noon.AddSeconds(-20), menuItemExists: false));
            db.AddRange(
                later,
                earlier,
                expired,
                rejected,
                accepted,
                OnlineTestData.Request(other.RestaurantId, Noon, 1)
            );
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);

        var page = await PendingAsync(staff);

        Assert.Equal(Noon, page.Now);
        Assert.Equal(new[] { 3, 4 }, page.Items.Select(r => r.Number));
        // Only a waiting delivery needs the fee bands.
        Assert.Null(page.Delivery);
        var first = page.Items[0];
        Assert.Equal("PICKUP", first.Fulfillment);
        Assert.Equal("Marco", first.CustomerName);
        Assert.Equal("+393331234567", first.CustomerPhone);
        Assert.Equal(Noon.AddMinutes(5), first.ExpiresAt);
        Assert.Equal("it", first.DefaultLanguage);
        Assert.Equal(2400, first.ItemsTotalCents);
        var line = Assert.Single(first.Items);
        Assert.Equal(("Ramen", 2, "Senza cipolla"), (line.NameIt, line.Quantity, line.Remark));
        Assert.Equal("Media", Assert.Single(line.Options).NameIt);
        Assert.Null(line.Status);

        // The accepted one is in progress; nothing else is.
        var active = Assert.Single((await ActiveAsync(staff)).Items);
        Assert.Equal(
            (6, "PICKUP", "+393331234567"),
            (active.Number, active.Channel, active.CustomerPhone)
        );
        Assert.Equal((1, 1, 0), (active.ItemCount, active.NewItemCount, active.ReadyItemCount));

        // A request expires at ExpiresAt exactly.
        host.Clock.Set(MondayNoon.AddMinutes(5));
        Assert.Equal(new[] { 4 }, (await PendingAsync(staff)).Items.Select(r => r.Number));

        using var anonymous = host.Browser();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymous.GetAsync("/api/staff/online/pending")).StatusCode
        );
    }

    [Fact]
    public async Task NotAccepted_ListsRequestsStaffSawThatEndedInTheLastDay_LatestFirst()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var other = await OnlineTestData.SeedShopAsync(database);
        await using (var db = database.CreateContext())
        {
            var expired = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-30), 1);
            var rejected = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-3), 2);
            rejected.RejectedAt = Noon.AddMinutes(-1);
            rejected.RejectReason = OnlineRejectReason.SoldOut;
            // Paid online: the hold was placed, so staff saw it before it expired.
            var paid = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-20), 3);
            PayOnline(paid, authorized: true);
            paid.ExpiresAt = Noon.AddMinutes(-5);
            // Never paid: it never reached staff.
            var unpaid = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-50), 4);
            PayOnline(unpaid, authorized: false);
            unpaid.ExpiresAt = Noon.AddMinutes(-15);
            var dayOld = OnlineTestData.Request(shop.RestaurantId, Noon.AddHours(-25), 5);
            // Expires within the day, but was rejected more than a day ago.
            var oldRejection = OnlineTestData.Request(
                shop.RestaurantId,
                Noon.AddHours(-24).AddMinutes(-5),
                6
            );
            oldRejection.RejectedAt = Noon.AddHours(-24).AddMinutes(-2);
            var waiting = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-2), 7);
            var accepted = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-40), 8);
            db.Add(OnlineTestData.Accept(accepted, Noon.AddMinutes(-35), menuItemExists: false));
            db.AddRange(
                expired,
                rejected,
                paid,
                unpaid,
                dayOld,
                oldRejection,
                waiting,
                accepted,
                OnlineTestData.Request(other.RestaurantId, Noon.AddMinutes(-30), 1)
            );
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);

        var page = await NotAcceptedAsync(staff);

        Assert.Equal(Noon, page.Now);
        Assert.Equal(new[] { 2, 3, 1 }, page.Items.Select(r => r.Number));
        var first = page.Items[0];
        Assert.Equal(
            ("REJECTED", "SOLD_OUT", Noon.AddMinutes(-1), false),
            (first.Outcome, first.RejectReason, first.EndedAt, first.Paid)
        );
        Assert.Equal(("Marco", "+393331234567"), (first.CustomerName, first.CustomerPhone));
        Assert.Equal(
            ("PICKUP", "it", 2400L),
            (first.Fulfillment, first.DefaultLanguage, first.AmountCents)
        );
        Assert.Equal("Ramen", Assert.Single(first.Items).NameIt);
        Assert.True(page.Items[1].Paid);
        Assert.Equal(
            ("EXPIRED", (string?)null, Noon.AddMinutes(-20)),
            (page.Items[2].Outcome, page.Items[2].RejectReason, page.Items[2].EndedAt)
        );

        // A request leaves the list 24 hours after it ended; the one waiting before has expired since.
        host.Clock.Set(MondayNoon.AddHours(24).AddMinutes(-19));
        Assert.Equal(
            new[] { 7, 2, 3 },
            (await NotAcceptedAsync(staff)).Items.Select(r => r.Number)
        );

        using var anonymous = host.Browser();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymous.GetAsync("/api/staff/online/not-accepted")).StatusCode
        );
    }

    [Fact]
    public async Task Reject_BelowMinOrder_DeliveryOnlyAndShownToCustomerAndStaff()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var delivery = Delivery(shop, Noon, 1);
        var pickup = OnlineTestData.Request(shop.RestaurantId, Noon, 2);
        await using (var db = database.CreateContext())
        {
            db.AddRange(delivery, pickup);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var customer = host.Browser();

        await AssertErrorAsync(
            await RejectAsync(staff, pickup.Id, "BELOW_MIN_ORDER"),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await RejectAsync(staff, delivery.Id, "BELOW_MIN_ORDER")).StatusCode
        );

        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{delivery.StatusToken}"
            )
        )!;
        Assert.Equal(("REJECTED", "BELOW_MIN_ORDER"), (status.Phase, status.RejectReason));
        Assert.Equal(
            "BELOW_MIN_ORDER",
            Assert.Single((await NotAcceptedAsync(staff)).Items).RejectReason
        );
        await using var check = database.CreateContext();
        Assert.Equal(
            OnlineRejectReason.BelowMinOrder,
            (await check.OnlineRequests.SingleAsync(r => r.Id == delivery.Id)).RejectReason
        );
    }

    private static async Task<OnlineNotAcceptedPage> NotAcceptedAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<OnlineNotAcceptedPage>("/api/staff/online/not-accepted"))!;

    // Turns a request into an online payment, with its card hold placed or still awaited.
    private static void PayOnline(OnlineRequest request, bool authorized)
    {
        request.PaymentMethod = OnlinePaymentMethod.Online;
        request.PaymentAmountCents = request.ItemsTotalCents;
        request.PaymentLanguage = "it";
        request.CheckoutSessionId = $"cs_test_{request.Number}";
        if (!authorized)
            return;
        request.AuthorizedAt = request.SubmittedAt.AddMinutes(1);
        request.PaymentIntentId = $"pi_test_{request.Number}";
    }

    [Fact]
    public async Task Pending_WaitingDelivery_CarriesTheCurrentBandsAndStartingPoint()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        await using (var db = database.CreateContext())
        {
            db.Add(Delivery(shop, Noon, 1));
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        // Without a starting point or bands (delivery set up and cleared again) the block is still there,
        // so the page can say there is nothing to pick.
        var empty = (await PendingAsync(staff)).Delivery!;
        Assert.Null(empty.OriginLat);
        Assert.Null(empty.OriginLng);
        Assert.Empty(empty.Tiers);

        await using (var db = database.CreateContext())
        {
            db.DeliveryTiers.AddRange(
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 6000,
                    FeeCents = 400,
                    MinOrderCents = 2500,
                },
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 3000,
                    FeeCents = 0,
                }
            );
            await db.SaveChangesAsync();
            await db
                .Restaurants.Where(r => r.Id == shop.RestaurantId)
                .ExecuteUpdateAsync(u =>
                    u.SetProperty(r => r.DeliveryOriginLat, 43.880153m)
                        .SetProperty(r => r.DeliveryOriginLng, 11.096122m)
                );
        }
        var delivery = (await PendingAsync(staff)).Delivery!;
        Assert.Equal((43.880153m, 11.096122m), (delivery.OriginLat, delivery.OriginLng));
        Assert.Equal(
            // Each band's minimum order comes too, so the page can say when the band picked is short.
            [new DeliveryTierResponse(3000, 0), new DeliveryTierResponse(6000, 400, 2500)],
            delivery.Tiers
        );
    }

    [Fact]
    public async Task Accept_CreatesSessionOrderAndItems_AtAcceptanceTime()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        using var customer = host.Browser();
        var submitted = await SubmitAsync(customer, shop, shop.Spicy.Id, 1450, [shop.HotOptionId]);
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        var request = Assert.Single((await PendingAsync(staff)).Items);
        host.Clock.Advance(TimeSpan.FromMinutes(3));
        var acceptedAt = Noon.AddMinutes(3);

        var response = await AcceptAsync(staff, request.Id, 20);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var accepted = (await response.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!;
        Assert.Equal((submitted.Number, "PICKUP"), (accepted.Number, accepted.Channel));
        Assert.Equal(
            (acceptedAt, acceptedAt.AddMinutes(20)),
            (accepted.AcceptedAt, accepted.EstimatedAt)
        );
        Assert.Equal("Marco Rossi", accepted.CustomerName);
        Assert.Equal(
            (1, 1, 0),
            (accepted.ItemCount, accepted.NewItemCount, accepted.ReadyItemCount)
        );

        await using (var db = database.CreateContext())
        {
            var stored = await db.OnlineRequests.SingleAsync(r => r.Id == request.Id);
            Assert.Equal(acceptedAt, stored.AcceptedAt);
            Assert.Equal(acceptedAt.AddMinutes(20), stored.EstimatedAt);
            var session = await db
                .DiningSessions.Include(s => s.Orders)
                    .ThenInclude(o => o.Items)
                .SingleAsync(s => s.Id == stored.SessionId);
            Assert.Equal(SessionChannel.Pickup, session.Channel);
            Assert.Equal(DiningSessionStatus.Active, session.Status);
            Assert.Equal((acceptedAt, 1), (session.OpenedAt, session.BillVersion));
            Assert.Null(session.TableId);
            Assert.Null(session.TableLabelSnapshot);
            Assert.Null(session.JoinCodeCiphertext);
            var order = Assert.Single(session.Orders);
            Assert.Equal(acceptedAt, order.CreatedAt);
            Assert.Equal(stored.ClientRequestId, order.ClientRequestId);
            Assert.Equal((2900L, "it"), (order.TotalAmountCents, order.DefaultLanguageSnapshot));
            var item = Assert.Single(order.Items);
            Assert.Equal(shop.Spicy.Id, item.MenuItemId);
            Assert.Equal(
                (OrderItemStatus.New, 1450L, 2),
                (item.Status, item.UnitPriceCents, item.Quantity)
            );
            Assert.Equal(new[] { "GLUTEN", "SESAME" }, item.AllergenCodesSnapshot.Order());
            Assert.Equal(
                ("Piccantezza", "Piccante", 150L),
                (
                    item.OptionsSnapshot.Single().GroupNameIt,
                    item.OptionsSnapshot.Single().NameIt,
                    item.OptionsSnapshot.Single().PriceDeltaCents
                )
            );
        }

        // It reaches the kitchen now, raises the arrival watermark and is named by its online ticket.
        var kitchen = (await staff.GetFromJsonAsync<KitchenPage>("/api/staff/orders?status=NEW"))!;
        Assert.Equal(acceptedAt, kitchen.LatestQueuedAt);
        var ticket = Assert.Single(kitchen.Items);
        Assert.Equal(("PICKUP", null), (ticket.Channel, ticket.TableLabel));
        Assert.Equal(
            new OnlineTicketResponse(submitted.Number, "Marco Rossi", acceptedAt.AddMinutes(20)),
            ticket.Online
        );
        Assert.Empty((await PendingAsync(staff)).Items);
        Assert.Equal(accepted, Assert.Single((await ActiveAsync(staff)).Items));
        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{submitted.StatusToken}"
            )
        )!;
        Assert.Equal(("ACCEPTED", "ACTIVE"), (status.Phase, status.SessionStatus));
        Assert.Equal("NEW", Assert.Single(status.Items).Status);
    }

    [Fact]
    public async Task Accept_OnlyWhileWaiting_AndIgnoresPauseHoursAndSoldOut()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var other = await OnlineTestData.SeedShopAsync(database);
        var waiting = OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        var expiring = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-10), 2);
        var lastMoment = OnlineTestData.Request(
            shop.RestaurantId,
            Noon.AddMinutes(-10).AddSeconds(1),
            3
        );
        var foreign = OnlineTestData.Request(other.RestaurantId, Noon, 1);
        await using (var db = database.CreateContext())
        {
            db.AddRange(waiting, expiring, lastMoment, foreign);
            await db.SaveChangesAsync();
            // Paused, outside the hours and sold out: none of these stops a decision on a valid request.
            await db
                .Restaurants.Where(r => r.Id == shop.RestaurantId)
                .ExecuteUpdateAsync(u => u.SetProperty(r => r.OnlinePausedUntil, Noon.AddHours(5)));
            await db
                .MenuItems.Where(m => m.Id == shop.Dish.Id)
                .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsAvailable, false));
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);

        foreach (var minutes in new[] { 0, 15, 60, -10 })
            await AssertErrorAsync(
                await AcceptAsync(staff, waiting.Id, minutes),
                HttpStatusCode.BadRequest,
                "VALIDATION_FAILED"
            );
        await AssertErrorAsync(
            await PostAsync(staff, $"/api/staff/online/requests/{waiting.Id}/accept", new { }),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        await AssertErrorAsync(
            await AcceptAsync(staff, expiring.Id, 10),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(staff, lastMoment.Id, 10)).StatusCode);
        foreach (var missing in new[] { foreign.Id, Guid.NewGuid() })
            await AssertErrorAsync(
                await AcceptAsync(staff, missing, 10),
                HttpStatusCode.NotFound,
                "ONLINE_REQUEST_NOT_FOUND"
            );

        // A suspended restaurant starts no new work, like opening a table.
        await using (var db = database.CreateContext())
            await db
                .Restaurants.Where(r => r.Id == shop.RestaurantId)
                .ExecuteUpdateAsync(u =>
                    u.SetProperty(r => r.ServiceStatus, RestaurantServiceStatus.Suspended)
                );
        await AssertErrorAsync(
            await AcceptAsync(staff, waiting.Id, 10),
            HttpStatusCode.Conflict,
            "SERVICE_SUSPENDED"
        );
        await using (var db = database.CreateContext())
            await db
                .Restaurants.Where(r => r.Id == shop.RestaurantId)
                .ExecuteUpdateAsync(u =>
                    u.SetProperty(r => r.ServiceStatus, RestaurantServiceStatus.Active)
                );

        host.Clock.Set(MondayNoon.AddHours(4));
        await AssertErrorAsync(
            await AcceptAsync(staff, waiting.Id, 10),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        host.Clock.Set(MondayNoon.AddMinutes(9));
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(staff, waiting.Id, 45)).StatusCode);
        await AssertErrorAsync(
            await AcceptAsync(staff, waiting.Id, 45),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        await AssertErrorAsync(
            await RejectAsync(staff, waiting.Id, null),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
    }

    [Fact]
    public async Task Reject_RecordsOptionalReason_AndIsFinal()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var busy = OnlineTestData.Request(shop.RestaurantId, Noon, 1);
        var silent = OnlineTestData.Request(shop.RestaurantId, Noon, 2);
        var expired = OnlineTestData.Request(shop.RestaurantId, Noon.AddMinutes(-10), 3);
        await using (var db = database.CreateContext())
        {
            db.AddRange(busy, silent, expired);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var customer = host.Browser();

        foreach (var reason in new[] { "OUT_OF_RANGE", "BELOW_MIN_ORDER", "LATE", "busy" })
            await AssertErrorAsync(
                await RejectAsync(staff, busy.Id, reason),
                HttpStatusCode.BadRequest,
                "VALIDATION_FAILED"
            );
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await RejectAsync(staff, busy.Id, "BUSY")).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await RejectAsync(staff, silent.Id, null)).StatusCode
        );
        await AssertErrorAsync(
            await RejectAsync(staff, expired.Id, "CLOSING"),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        await AssertErrorAsync(
            await RejectAsync(staff, busy.Id, "BUSY"),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        await AssertErrorAsync(
            await AcceptAsync(staff, silent.Id, 10),
            HttpStatusCode.Conflict,
            "ONLINE_REQUEST_CHANGED"
        );
        await AssertErrorAsync(
            await RejectAsync(staff, Guid.NewGuid(), null),
            HttpStatusCode.NotFound,
            "ONLINE_REQUEST_NOT_FOUND"
        );

        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{busy.StatusToken}"
            )
        )!;
        Assert.Equal(("REJECTED", "BUSY"), (status.Phase, status.RejectReason));
        await using var check = database.CreateContext();
        var stored = await check.OnlineRequests.SingleAsync(r => r.Id == silent.Id);
        Assert.Equal((Noon, (OnlineRejectReason?)null), (stored.RejectedAt, stored.RejectReason));
        Assert.Empty((await PendingAsync(staff)).Items);
        Assert.Empty(
            await check
                .DiningSessions.Where(s => s.RestaurantId == shop.RestaurantId)
                .ToArrayAsync()
        );
    }

    // Accept locks the request row after restaurant SHARE; reject is one conditional update of that row.
    // Whichever runs first, the other sees a request that is no longer waiting.
    [Fact]
    public async Task AcceptAndReject_Racing_ExactlyOneWins()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var requests = Enumerable
            .Range(1, 6)
            .Select(n => OnlineTestData.Request(shop.RestaurantId, Noon, n, shop.Dish.Id))
            .ToArray();
        await using (var db = database.CreateContext())
        {
            db.AddRange(requests);
            await db.SaveChangesAsync();
        }
        using var first = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var second = await OnlineTestData.LoginAsync(host, shop.Owner);

        foreach (var request in requests)
        {
            var results = await Task.WhenAll(
                AcceptAsync(first, request.Id, 10),
                RejectAsync(second, request.Id, "SOLD_OUT"),
                AcceptAsync(second, request.Id, 20)
            );
            Assert.Single(results, r => r.IsSuccessStatusCode);
            foreach (var lost in results.Where(r => !r.IsSuccessStatusCode))
                await AssertErrorAsync(lost, HttpStatusCode.Conflict, "ONLINE_REQUEST_CHANGED");
        }
        await using var check = database.CreateContext();
        var stored = await check
            .OnlineRequests.Where(r => r.RestaurantId == shop.RestaurantId)
            .ToArrayAsync();
        Assert.All(stored, r => Assert.True((r.AcceptedAt is null) != (r.RejectedAt is null)));
        Assert.Equal(
            stored.Count(r => r.AcceptedAt is not null),
            await check.DiningSessions.CountAsync(s => s.RestaurantId == shop.RestaurantId)
        );
    }

    // Dish deletion takes restaurant UPDATE, acceptance restaurant SHARE: an accepted line keeps its menu link
    // only while the dish exists, and its snapshot either way.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Accept_RacingDishDeletion_KeepsTheSnapshot(bool acceptFirst)
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var request = OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.Add(request);
            await db.SaveChangesAsync();
        }
        var gate = new OnlineLockGate(acceptFirst ? "FOR SHARE" : "FOR UPDATE", hold: true);
        var waiting = new OnlineLockGate(acceptFirst ? "FOR UPDATE" : "FOR SHARE", hold: false);
        await using var firstDb = OnlineTestData.Intercepted(database, gate);
        await using var secondDb = OnlineTestData.Intercepted(database, waiting);
        async Task<object> Accept() =>
            await OnlineTestData
                .Staff(acceptFirst ? firstDb : secondDb, host.Clock)
                .AcceptAsync(shop.RestaurantId, request.Id, new OnlineAcceptInput(10), default);
        async Task<object> Delete() =>
            await new CatalogDeletionService(acceptFirst ? secondDb : firstDb).DeleteMenuItemAsync(
                shop.RestaurantId,
                shop.Dish.Id
            );
        var started = acceptFirst ? Accept() : Delete();
        Task<object>? next = null;
        try
        {
            await gate.Acquired.Task.WaitAsync(TimeSpan.FromSeconds(10));
            next = acceptFirst ? Delete() : Accept();
            await waiting.Attempted.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await Task.Delay(200);
            Assert.False(next.IsCompleted);
        }
        finally
        {
            gate.Release.TrySetResult();
        }
        await started;
        await next!;

        await using var check = database.CreateContext();
        var item = await check.OrderItems.SingleAsync(i => i.RestaurantId == shop.RestaurantId);
        Assert.Null(item.MenuItemId);
        Assert.Equal(("Ramen", 1200L), (item.NameItSnapshot, item.UnitPriceCents));
        Assert.False(await check.MenuItems.AnyAsync(m => m.Id == shop.Dish.Id));
    }

    [Fact]
    public async Task AcceptedSession_UsesTheExistingKitchenPassAndBillPaths()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var paid = OnlineTestData.Request(shop.RestaurantId, Noon, 7, shop.Dish.Id);
        var voided = OnlineTestData.Request(shop.RestaurantId, Noon, 8, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.AddRange(paid, voided);
            await db.SaveChangesAsync();
        }
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(owner, paid.Id, 30)).StatusCode);
        host.Clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(owner, voided.Id, 10)).StatusCode);
        var estimated = Noon.AddMinutes(30);

        // Every ACTIVE session, oldest first, named by its online ticket with the phone for the owner.
        var active = (
            await owner.GetFromJsonAsync<ActiveSessionsPage>("/api/staff/sessions/active")
        )!;
        Assert.Equal(new[] { 7, 8 }, active.Items.Select(s => s.Online!.Number));
        var bill = active.Items[0];
        Assert.Equal(("PICKUP", null, null), (bill.Channel, bill.TableId, bill.TableLabel));
        Assert.Equal(
            new OnlineBillResponse(7, "Marco", "+393331234567", estimated, null, null, null),
            bill.Online
        );
        Assert.Equal((2400L, 1, 1), (bill.TotalAmountCents, bill.OrderCount, bill.NewItemCount));
        Assert.Null(bill.DeliveryFeeCents);

        var order = (
            await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{bill.SessionId}/bill")
        )!.Orders.Single();
        Assert.Equal(7, order.Online!.Number);
        var itemId = order.Items.Single().Id;
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/orders/{order.Id}/items/{itemId}/ready",
                    new { }
                )
            ).StatusCode
        );
        var pass = Assert.Single(
            (await owner.GetFromJsonAsync<PassPage>("/api/staff/pass"))!.Items
        );
        Assert.Equal(("PICKUP", null), (pass.Channel, pass.TableLabel));
        Assert.Equal(new OnlineTicketResponse(7, "Marco", estimated), pass.Online);

        // An online session always has its order, so it can never close as an empty table.
        await AssertErrorAsync(
            await PostAsync(
                owner,
                $"/api/staff/sessions/{bill.SessionId}/close-empty",
                new
                {
                    expectedBillVersion = 1,
                    confirmedTotalCents = 0,
                    guestsLeftConfirmed = true,
                }
            ),
            HttpStatusCode.Conflict,
            "SESSION_HAS_ORDERS"
        );
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/owner/sessions/{bill.SessionId}/checkout",
                    new { expectedBillVersion = 1, confirmedTotalCents = 2400 }
                )
            ).StatusCode
        );

        // Cancelling every dish leaves a zero bill that closes as VOIDED.
        host.Clock.Advance(TimeSpan.FromMinutes(1));
        var second = (
            await owner.GetFromJsonAsync<BillPage>(
                $"/api/staff/sessions/{active.Items[1].SessionId}/bill"
            )
        )!.Orders.Single();
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/orders/{second.Id}/items/{second.Items.Single().Id}/cancel",
                    new { }
                )
            ).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/sessions/{second.SessionId}/close-void",
                    new
                    {
                        expectedBillVersion = 2,
                        confirmedTotalCents = 0,
                        guestsLeftConfirmed = true,
                    }
                )
            ).StatusCode
        );

        Assert.Empty(
            (await owner.GetFromJsonAsync<ActiveSessionsPage>("/api/staff/sessions/active"))!.Items
        );
        Assert.Empty((await ActiveAsync(owner)).Items);
        var history = (await owner.GetFromJsonAsync<HistoryPage>("/api/staff/history"))!;
        Assert.Equal(
            new[] { ("VOIDED", 8), ("PAID", 7) },
            history.Items.Select(s => (s.CloseReason!, s.Online!.Number))
        );
        Assert.All(history.Items, s => Assert.Null(s.TableLabel));
        // A later mode change does not invalidate a completed checkout.
        await SetDineInAsync(shop, false);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/owner/sessions/{bill.SessionId}/checkout",
                    new { expectedBillVersion = 1, confirmedTotalCents = 2400 }
                )
            ).StatusCode
        );
        using var customer = host.Browser();
        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{paid.StatusToken}"
            )
        )!;
        Assert.Equal(("CLOSED", "PAID"), (status.SessionStatus, status.CloseReason));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task HandOver_TwoDevices_StampsAllReadyLinesOnceAndKeepsTheBillOpen(bool delivery)
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var request = delivery
            ? Delivery(shop, Noon, 1)
            : OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        request.Lines.Add(OnlineTestData.Line(shop.Dish.Id, 600, 1));
        request.Lines.Add(OnlineTestData.Line(shop.Dish.Id, 800, 1));
        request.ItemsTotalCents += 1400;
        await using (var db = database.CreateContext())
        {
            if (delivery)
                db.DeliveryTiers.Add(
                    new DeliveryTier
                    {
                        RestaurantId = shop.RestaurantId,
                        MaxMeters = 4000,
                        FeeCents = 250,
                    }
                );
            db.Add(request);
            await db.SaveChangesAsync();
        }
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        var accepted = await AcceptAsync(
            owner,
            request.Id,
            30,
            delivery ? 250 : null,
            delivery ? 4000 : null
        );
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        var sessionId = (
            await accepted.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>()
        )!.SessionId;
        var path = $"/api/staff/sessions/{sessionId}/handover";
        async Task<BillPage> BillAsync() =>
            (await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{sessionId}/bill"))!;
        var order = Assert.Single((await BillAsync()).Orders);
        Task<HttpResponseMessage> LineAsync(int index, string action) =>
            PostAsync(
                staff,
                $"/api/staff/orders/{order.Id}/items/{order.Items[index].Id}/{action}",
                new { }
            );

        Assert.Equal(HttpStatusCode.OK, (await LineAsync(0, "ready")).StatusCode);
        await AssertErrorAsync(
            await PostAsync(staff, path, new { }),
            HttpStatusCode.Conflict,
            "ONLINE_ORDER_NOT_READY"
        );
        Assert.Equal(HttpStatusCode.OK, (await LineAsync(1, "ready")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await LineAsync(2, "cancel")).StatusCode);
        await AssertErrorAsync(
            await LineAsync(0, "served"),
            HttpStatusCode.Conflict,
            "ONLINE_HANDOVER_REQUIRED"
        );
        await AssertErrorAsync(
            await staff.PostAsJsonAsync(path, new { }),
            HttpStatusCode.BadRequest,
            "CSRF_VALIDATION_FAILED"
        );
        var other = await OnlineTestData.SeedShopAsync(database);
        using var foreign = await OnlineTestData.LoginAsync(host, other.Staff);
        await AssertErrorAsync(
            await PostAsync(foreign, path, new { }),
            HttpStatusCode.NotFound,
            "SESSION_NOT_FOUND"
        );
        Assert.Equal(2, (await staff.GetFromJsonAsync<PassPage>("/api/staff/pass"))!.TotalCount);
        var before = await BillAsync();
        host.Clock.Advance(TimeSpan.FromMinutes(1));
        var results = await Task.WhenAll(
            PostAsync(staff, path, new { }),
            PostAsync(owner, path, new { })
        );
        var success = Assert.Single(results, r => r.IsSuccessStatusCode);
        Assert.Equal(
            new HandoverResponse(sessionId, 2),
            await success.Content.ReadFromJsonAsync<HandoverResponse>()
        );
        await AssertErrorAsync(
            Assert.Single(results, r => !r.IsSuccessStatusCode),
            HttpStatusCode.Conflict,
            "ORDER_ITEM_CHANGED"
        );
        Assert.Empty((await staff.GetFromJsonAsync<PassPage>("/api/staff/pass"))!.Items);
        var after = await BillAsync();
        Assert.Equal(before.Summary, after.Summary);
        Assert.Equal(before.Orders.Single().ProcessedAt, after.Orders.Single().ProcessedAt);
        await using var check = database.CreateContext();
        var lines = await check.OrderItems.Where(i => i.OrderId == order.Id).ToArrayAsync();
        Assert.Null(Assert.Single(lines, i => i.Status == OrderItemStatus.Cancelled).ServedAt);
        Assert.All(
            lines.Where(i => i.Status == OrderItemStatus.Ready),
            i => Assert.Equal(Noon.AddMinutes(1), i.ServedAt)
        );

        var closed = await PostAsync(
            owner,
            $"/api/owner/sessions/{sessionId}/checkout",
            new
            {
                expectedBillVersion = after.Summary.BillVersion,
                confirmedTotalCents = after.Summary.TotalAmountCents,
            }
        );
        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        await AssertErrorAsync(
            await PostAsync(staff, path, new { }),
            HttpStatusCode.Conflict,
            "SESSION_CLOSED"
        );
    }

    [Fact]
    public async Task Accept_Delivery_TakesTheFeeAndDeliveryTimes_WhateverTheSwitch()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var delivery = Delivery(shop, Noon, 1);
        var free = Delivery(shop, Noon, 2);
        var far = Delivery(shop, Noon, 3);
        var pickup = OnlineTestData.Request(shop.RestaurantId, Noon, 4, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.AddRange(delivery, free, far, pickup);
            await db.SaveChangesAsync();
        }
        // The seeded shop has delivery off: the switch only stops new submissions, not decisions.
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);

        foreach (
            var (id, minutes, fee) in new (Guid, int, long?)[]
            {
                (delivery.Id, 10, 250), // pickup times
                (delivery.Id, 20, 250),
                (delivery.Id, 120, 250),
                (delivery.Id, 60, null), // the fee is required, 0 when free
                (delivery.Id, 60, -1),
                (delivery.Id, 60, InputRules.MaxSafeCents - 2400 + 1),
                (pickup.Id, 20, 0), // pickup takes no fee
                (pickup.Id, 15, null),
                (pickup.Id, 60, null),
                (pickup.Id, 75, null),
            }
        )
            await AssertErrorAsync(
                await AcceptAsync(staff, id, minutes, fee),
                HttpStatusCode.BadRequest,
                "VALIDATION_FAILED"
            );

        await AssertErrorAsync(
            await AcceptAsync(staff, delivery.Id, 60, 987),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        await AssertErrorAsync(
            await AcceptAsync(staff, delivery.Id, 60, 250, 4000),
            HttpStatusCode.Conflict,
            "DELIVERY_FEE_CHANGED"
        );
        await using (var db = database.CreateContext())
        {
            db.DeliveryTiers.AddRange(
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 1000,
                    FeeCents = 0,
                },
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 4000,
                    FeeCents = 250,
                    MinOrderCents = 3000,
                }
            );
            await db.SaveChangesAsync();
        }
        await AssertErrorAsync(
            await AcceptAsync(staff, delivery.Id, 60, 250),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        await AssertErrorAsync(
            await AcceptAsync(staff, delivery.Id, 60, 987, 4000),
            HttpStatusCode.Conflict,
            "DELIVERY_FEE_CHANGED"
        );
        // Below the chosen minimum remains a warning for staff.
        var response = await AcceptAsync(staff, delivery.Id, 60, 250, 4000);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var accepted = (await response.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!;
        Assert.Equal(
            ("DELIVERY", 250L, 2650L),
            (accepted.Channel, accepted.DeliveryFeeCents, accepted.TotalAmountCents)
        );
        Assert.Equal(
            ("Via Roma 1, Milano", "Citofono 3"),
            (accepted.DeliveryAddress, accepted.DeliveryNotes)
        );
        Assert.Equal((Noon, Noon.AddMinutes(60)), (accepted.AcceptedAt, accepted.EstimatedAt));
        Assert.Equal(accepted, Assert.Single((await ActiveAsync(staff)).Items));
        await using (var db = database.CreateContext())
        {
            var session = await db.DiningSessions.SingleAsync(s => s.Id == accepted.SessionId);
            Assert.Equal(
                (SessionChannel.Delivery, 250L),
                (session.Channel, session.DeliveryFeeCents)
            );
        }
        using var customer = host.Browser();
        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{delivery.StatusToken}"
            )
        )!;
        Assert.Equal(
            ("DELIVERY", 250L, 2650L),
            (status.Fulfillment, status.DeliveryFeeCents, status.TotalAmountCents)
        );
        var waitingStatus = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{far.StatusToken}"
            )
        )!;
        Assert.Equal(
            (null, 2400L),
            (waitingStatus.DeliveryFeeCents, waitingStatus.TotalAmountCents)
        );

        var freeOrder = (
            await (
                await AcceptAsync(staff, free.Id, 90, 0, 1000)
            ).Content.ReadFromJsonAsync<OnlineActiveOrderResponse>()
        )!;
        Assert.Equal((0L, 2400L), (freeOrder.DeliveryFeeCents, freeOrder.TotalAmountCents));
        Assert.Equal(Noon.AddMinutes(90), freeOrder.EstimatedAt);
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await RejectAsync(staff, far.Id, "OUT_OF_RANGE")).StatusCode
        );
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(staff, pickup.Id, 20)).StatusCode);
    }

    [Fact]
    public async Task Accept_ManualDelivery_UsesTheCurrentBandAndStoredCoupon()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var request = Delivery(shop, Noon, 1);
        request.CouponCode = "EAT10";
        request.CouponPercentOff = 10;
        await using (var db = database.CreateContext())
        {
            db.AddRange(
                request,
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 4000,
                    FeeCents = 300,
                }
            );
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        Assert.Null(
            Assert.Single((await PendingAsync(staff)).Delivery!.Tiers).FreeDeliveryMinCents
        );
        await using (var db = database.CreateContext())
        {
            await db
                .DeliveryTiers.Where(t => t.RestaurantId == shop.RestaurantId)
                .ExecuteUpdateAsync(u => u.SetProperty(t => t.FreeDeliveryMinCents, 2160L));
        }
        foreach (var (fee, band) in new (long, int)[] { (300, 4000), (0, 6000) })
            await AssertErrorAsync(
                await AcceptAsync(staff, request.Id, 30, fee, band),
                HttpStatusCode.Conflict,
                "DELIVERY_FEE_CHANGED"
            );

        var accepted = await AcceptAsync(staff, request.Id, 75, 0, 4000);
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        var order = (await accepted.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!;
        Assert.Equal((0L, 2160L), (order.DeliveryFeeCents, order.TotalAmountCents));
        Assert.Equal(Noon.AddMinutes(75), order.EstimatedAt);
    }

    // The fee counts in the bill while any dish does: PAID and NO_SHOW record it, a fully cancelled
    // delivery still closes as VOIDED at zero.
    [Fact]
    public async Task DeliveryBill_CountsTheFeeUntilEveryDishIsCancelled()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var paid = Delivery(shop, Noon, 1);
        var cancelled = Delivery(shop, Noon, 2);
        var missed = Delivery(shop, Noon, 3);
        await using (var db = database.CreateContext())
        {
            db.DeliveryTiers.Add(
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 4000,
                    FeeCents = 300,
                }
            );
            db.AddRange(paid, cancelled, missed);
            await db.SaveChangesAsync();
        }
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        foreach (var request in new[] { paid, cancelled, missed })
            Assert.Equal(
                HttpStatusCode.OK,
                (await AcceptAsync(owner, request.Id, 30, 300, 4000)).StatusCode
            );
        var active = (
            await owner.GetFromJsonAsync<ActiveSessionsPage>("/api/staff/sessions/active")
        )!;
        Assert.All(
            active.Items,
            bill => Assert.Equal((300L, 2700L), (bill.DeliveryFeeCents, bill.TotalAmountCents))
        );
        Assert.Equal(
            ("Via Roma 1, Milano", "Citofono 3"),
            (active.Items[0].Online!.DeliveryAddress, active.Items[0].Online!.DeliveryNotes)
        );
        Assert.Equal("DELIVERY", active.Items[0].Channel);
        var sessions = active.Items.ToDictionary(b => b.Online!.Number, b => b.SessionId);

        async Task<(Guid Order, Guid Item)> LineAsync(Guid session)
        {
            var order = (
                await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{session}/bill")
            )!.Orders.Single();
            Assert.Equal(2400L, order.PayableAmountCents);
            return (order.Id, order.Items.Single().Id);
        }
        async Task ItemAsync(Guid session, string action)
        {
            var (order, item) = await LineAsync(session);
            Assert.Equal(
                HttpStatusCode.OK,
                (
                    await PostAsync(
                        owner,
                        $"/api/staff/orders/{order}/items/{item}/{action}",
                        new { }
                    )
                ).StatusCode
            );
        }

        await ItemAsync(sessions[1], "ready");
        var closed = await PostAsync(
            owner,
            $"/api/owner/sessions/{sessions[1]}/checkout",
            new { expectedBillVersion = 1, confirmedTotalCents = 2700 }
        );
        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        Assert.Equal(
            2700L,
            (await closed.Content.ReadFromJsonAsync<BillSummaryResponse>())!.TotalAmountCents
        );

        await ItemAsync(sessions[2], "cancel");
        var zero = (
            await owner.GetFromJsonAsync<BillSummaryResponse>($"/api/staff/sessions/{sessions[2]}")
        )!;
        Assert.Equal(
            (300L, 0L, 2),
            (zero.DeliveryFeeCents, zero.TotalAmountCents, zero.BillVersion)
        );
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/sessions/{sessions[2]}/close-void",
                    new
                    {
                        expectedBillVersion = 2,
                        confirmedTotalCents = 0,
                        guestsLeftConfirmed = true,
                    }
                )
            ).StatusCode
        );

        await ItemAsync(sessions[3], "ready");
        var noShow = await PostAsync(
            owner,
            $"/api/owner/sessions/{sessions[3]}/close-no-show",
            new
            {
                expectedBillVersion = 1,
                confirmedTotalCents = 2700,
                noShowConfirmed = true,
            }
        );
        Assert.Equal(HttpStatusCode.OK, noShow.StatusCode);

        var history = (await owner.GetFromJsonAsync<HistoryPage>("/api/staff/history"))!;
        Assert.Equal(
            new[] { ("NO_SHOW", 2700L), ("VOIDED", 0L), ("PAID", 2700L) },
            history.Items.Select(s => (s.CloseReason!, s.TotalAmountCents))
        );
        Assert.All(history.Items, s => Assert.Equal(300L, s.DeliveryFeeCents));
    }

    // OWNER corrects the fee before closure against the bill version, which then moves on: a confirmation
    // frozen before the change can no longer close the bill.
    [Fact]
    public async Task DeliveryFee_OwnerCorrectsBeforeClosure_AgainstTheBillVersion()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var delivery = Delivery(shop, Noon, 1);
        var pickup = OnlineTestData.Request(shop.RestaurantId, Noon, 2, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.DeliveryTiers.Add(
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 4000,
                    FeeCents = 300,
                }
            );
            db.AddRange(delivery, pickup);
            await db.SaveChangesAsync();
        }
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        var session = (
            await (
                await AcceptAsync(owner, delivery.Id, 30, 300, 4000)
            ).Content.ReadFromJsonAsync<OnlineActiveOrderResponse>()
        )!.SessionId;
        var pickupSession = (
            await (
                await AcceptAsync(owner, pickup.Id, 20)
            ).Content.ReadFromJsonAsync<OnlineActiveOrderResponse>()
        )!.SessionId;

        await AssertErrorAsync(
            await FeeAsync(staff, session, new { expectedBillVersion = 1, deliveryFeeCents = 150 }),
            HttpStatusCode.Forbidden,
            "FORBIDDEN"
        );
        foreach (
            var invalid in new object[]
            {
                new { expectedBillVersion = 1, deliveryFeeCents = -1 },
                new { expectedBillVersion = 1, deliveryFeeCents = (long?)null },
                new { expectedBillVersion = 0, deliveryFeeCents = 150 },
                new
                {
                    expectedBillVersion = 1,
                    deliveryFeeCents = InputRules.MaxSafeCents - 2400 + 1,
                },
                new
                {
                    expectedBillVersion = 1,
                    deliveryFeeCents = 150,
                    reason = "typo",
                },
            }
        )
            await AssertErrorAsync(
                await FeeAsync(owner, session, invalid),
                HttpStatusCode.BadRequest,
                "VALIDATION_FAILED"
            );
        await AssertErrorAsync(
            await FeeAsync(owner, session, new { expectedBillVersion = 2, deliveryFeeCents = 150 }),
            HttpStatusCode.Conflict,
            "BILL_CHANGED"
        );
        await AssertErrorAsync(
            await FeeAsync(
                owner,
                pickupSession,
                new { expectedBillVersion = 1, deliveryFeeCents = 150 }
            ),
            HttpStatusCode.Conflict,
            "SESSION_NOT_DELIVERY"
        );
        await AssertErrorAsync(
            await FeeAsync(
                owner,
                Guid.NewGuid(),
                new { expectedBillVersion = 1, deliveryFeeCents = 150 }
            ),
            HttpStatusCode.NotFound,
            "SESSION_NOT_FOUND"
        );

        // The same fee changes nothing; a new one moves the bill version on.
        var same = await BillAsync(
            await FeeAsync(owner, session, new { expectedBillVersion = 1, deliveryFeeCents = 300 })
        );
        Assert.Equal(
            (1, 300L, 2700L),
            (same.BillVersion, same.DeliveryFeeCents, same.TotalAmountCents)
        );
        var corrected = await BillAsync(
            await FeeAsync(owner, session, new { expectedBillVersion = 1, deliveryFeeCents = 150 })
        );
        Assert.Equal(
            (2, 150L, 2550L),
            (corrected.BillVersion, corrected.DeliveryFeeCents, corrected.TotalAmountCents)
        );
        // A lost response repeated with the old version only learns the bill changed.
        await AssertErrorAsync(
            await FeeAsync(owner, session, new { expectedBillVersion = 1, deliveryFeeCents = 150 }),
            HttpStatusCode.Conflict,
            "BILL_CHANGED"
        );
        Assert.Equal(
            2550L,
            Assert
                .Single((await ActiveAsync(staff)).Items, o => o.SessionId == session)
                .TotalAmountCents
        );

        var order = (
            await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{session}/bill")
        )!.Orders.Single();
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/orders/{order.Id}/items/{order.Items.Single().Id}/ready",
                    new { }
                )
            ).StatusCode
        );
        await AssertErrorAsync(
            await PostAsync(
                owner,
                $"/api/owner/sessions/{session}/checkout",
                new { expectedBillVersion = 1, confirmedTotalCents = 2700 }
            ),
            HttpStatusCode.Conflict,
            "BILL_CHANGED"
        );
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/owner/sessions/{session}/checkout",
                    new { expectedBillVersion = 2, confirmedTotalCents = 2550 }
                )
            ).StatusCode
        );
        await AssertErrorAsync(
            await FeeAsync(owner, session, new { expectedBillVersion = 2, deliveryFeeCents = 0 }),
            HttpStatusCode.Conflict,
            "SESSION_CLOSED"
        );
        using var customer = host.Browser();
        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{delivery.StatusToken}"
            )
        )!;
        Assert.Equal(
            ("PAID", 150L, 2550L),
            (status.CloseReason, status.DeliveryFeeCents, status.TotalAmountCents)
        );
    }

    [Fact]
    public async Task DeliveryFee_VersionLimit_StillAllowsUnchangedFee()
    {
        var shop = await OnlineTestData.SeedShopAsync(database);
        var request = Delivery(shop, Noon, 1);
        var session = OnlineTestData.Accept(request, Noon, true);
        session.Channel = SessionChannel.Delivery;
        session.DeliveryFeeCents = 300;
        session.BillVersion = int.MaxValue;
        await using var db = database.CreateContext();
        db.AddRange(request, session);
        await db.SaveChangesAsync();
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        var same = await BillAsync(
            await FeeAsync(
                owner,
                session.Id,
                new { expectedBillVersion = int.MaxValue, deliveryFeeCents = 300 }
            )
        );
        Assert.Equal(int.MaxValue, same.BillVersion);
        await AssertErrorAsync(
            await FeeAsync(
                owner,
                session.Id,
                new { expectedBillVersion = int.MaxValue, deliveryFeeCents = 0 }
            ),
            HttpStatusCode.Conflict,
            "BILL_LIMIT_REACHED"
        );
    }

    private static async Task<HttpResponseMessage> FeeAsync(
        HttpClient client,
        Guid session,
        object body
    )
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Patch,
            $"/api/owner/sessions/{session}/delivery-fee"
        )
        {
            Content = JsonContent.Create(body),
        };
        request.Headers.Add("X-CSRF-TOKEN", await CsrfAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<BillSummaryResponse> BillAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<BillSummaryResponse>())!;
    }

    // NO_SHOW: online orders only, OWNER only, like PAID a positive receivable with no NEW dishes.
    [Fact]
    public async Task NoShow_ClosesOnlyOnlineOrders_ForTheOwner()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        var missed = OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        var cancelled = OnlineTestData.Request(shop.RestaurantId, Noon, 2, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.AddRange(missed, cancelled);
            await db.SaveChangesAsync();
        }
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(owner, missed.Id, 10)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(owner, cancelled.Id, 10)).StatusCode);
        var sessions = (await ActiveAsync(owner)).Items;
        var session = sessions.Single(o => o.Number == 1).SessionId;
        var order = (
            await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{session}/bill")
        )!.Orders.Single();
        string NoShow(Guid id) => $"/api/owner/sessions/{id}/close-no-show";
        object Body(long amount, bool confirmed = true, int version = 1) =>
            new
            {
                expectedBillVersion = version,
                confirmedTotalCents = amount,
                noShowConfirmed = confirmed,
            };

        await AssertErrorAsync(
            await PostAsync(staff, NoShow(session), Body(2400)),
            HttpStatusCode.Forbidden,
            "FORBIDDEN"
        );
        await AssertErrorAsync(
            await PostAsync(owner, NoShow(session), Body(2400, confirmed: false)),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        await AssertErrorAsync(
            await PostAsync(owner, NoShow(session), Body(2400, version: 2)),
            HttpStatusCode.Conflict,
            "BILL_CHANGED"
        );
        await AssertErrorAsync(
            await PostAsync(owner, NoShow(session), Body(2400)),
            HttpStatusCode.Conflict,
            "ORDERS_PENDING"
        );
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await PostAsync(
                    owner,
                    $"/api/staff/orders/{order.Id}/items/{order.Items.Single().Id}/ready",
                    new { }
                )
            ).StatusCode
        );
        host.Clock.Advance(TimeSpan.FromMinutes(40));
        var closed = await PostAsync(owner, NoShow(session), Body(2400));
        Assert.Equal(HttpStatusCode.OK, closed.StatusCode);
        var summary = (await closed.Content.ReadFromJsonAsync<BillSummaryResponse>())!;
        Assert.Equal(
            ("CLOSED", "NO_SHOW", 2400L),
            (summary.Status, summary.CloseReason, summary.TotalAmountCents)
        );
        // The identical repeat returns the stored result; the dish has left the pass.
        var repeat = await PostAsync(owner, NoShow(session), Body(2400));
        Assert.Equal(summary, await repeat.Content.ReadFromJsonAsync<BillSummaryResponse>());
        Assert.Empty((await owner.GetFromJsonAsync<PassPage>("/api/staff/pass"))!.Items);
        await using (var db = database.CreateContext())
            Assert.NotNull((await db.OrderItems.SingleAsync(i => i.OrderId == order.Id)).ServedAt);
        using var customer = host.Browser();
        var status = (
            await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
                $"/api/public/online-orders/{missed.StatusToken}"
            )
        )!;
        Assert.Equal(("CLOSED", "NO_SHOW"), (status.SessionStatus, status.CloseReason));
        var history = (
            await owner.GetFromJsonAsync<HistoryPage>("/api/staff/history?closeReason=NO_SHOW")
        )!;
        Assert.Equal(1, Assert.Single(history.Items).Online!.Number);

        // Every dish cancelled: a zero bill closes as VOIDED, never as not collected.
        var other = sessions.Single(o => o.Number == 2).SessionId;
        var second = (
            await owner.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{other}/bill")
        )!.Orders.Single();
        await PostAsync(
            owner,
            $"/api/staff/orders/{second.Id}/items/{second.Items.Single().Id}/cancel",
            new { }
        );
        await AssertErrorAsync(
            await PostAsync(owner, NoShow(other), Body(0, version: 2)),
            HttpStatusCode.Conflict,
            "SESSION_NOT_PAYABLE"
        );

        // A dine-in visit never closes as not collected.
        var table = await (
            await PostAsync(owner, "/api/owner/tables", new { tableLabel = "5" })
        ).Content.ReadFromJsonAsync<JsonElement>();
        var opened = await (
            await PostAsync(
                owner,
                $"/api/staff/tables/{table.GetProperty("id").GetGuid()}/open",
                new { }
            )
        ).Content.ReadFromJsonAsync<JsonElement>();
        var visit = opened.GetProperty("session").GetProperty("sessionId").GetGuid();
        await AssertErrorAsync(
            await PostAsync(owner, NoShow(visit), Body(0)),
            HttpStatusCode.Conflict,
            "SESSION_NOT_ONLINE"
        );
    }

    private async Task SetDineInAsync(OnlineShop shop, bool enabled)
    {
        await using var db = database.CreateContext();
        await db
            .Restaurants.Where(r => r.Id == shop.RestaurantId)
            .ExecuteUpdateAsync(u => u.SetProperty(r => r.DineInEnabled, enabled));
    }

    private static async Task ScanAsync(AccountTestHost host)
    {
        await using var scope = host.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<OnlineAutoClosure>().RunOnceAsync(default);
    }

    private static async Task<BillSummaryResponse> HistoryAsync(HttpClient client, Guid id) =>
        (await client.GetFromJsonAsync<BillPage>($"/api/staff/history/{id}"))!.Summary;

    [Fact]
    public async Task AutoClose_StartupCatchesUpInBatchesButLeavesFutureReservationsOpen()
    {
        var shop = await OnlineTestData.SeedShopAsync(database);
        await SetDineInAsync(shop, false);
        await using (var db = database.CreateContext())
        {
            for (int i = 1; i <= 52; i++)
            {
                var request = OnlineTestData.Request(
                    shop.RestaurantId,
                    Noon.AddHours(-1),
                    i,
                    shop.Dish.Id
                );
                var session = OnlineTestData.Accept(request, request.SubmittedAt, true);
                if (i == 52)
                    request.RequestedPickupAt = request.EstimatedAt = Noon.AddDays(2);
                db.AddRange(request, session);
            }
            await db.SaveChangesAsync();
        }
        using var host = new AccountTestHost(database, autoCloseWorker: true);
        host.Clock.Set(MondayNoon);
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        await using var read = database.CreateContext();
        var closed = read.DiningSessions.Where(s =>
            s.RestaurantId == shop.RestaurantId && s.CloseReason == SessionCloseReason.AutoClosed
        );
        for (int i = 0; i < 200 && await closed.CountAsync() < 51; i++)
            await Task.Delay(50);
        Assert.Equal(51, await closed.CountAsync());
        var future = Assert.Single((await ActiveAsync(staff)).Items);
        Assert.Equal(Noon.AddDays(2), future.EstimatedAt);
    }

    [Fact]
    public async Task AutoClose_OnlineOnly_ValidatesCurrentServiceAndClosesOnce()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        await SetDineInAsync(shop, false);
        var request = OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        await using (var db = database.CreateContext())
        {
            db.Add(request);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        using var customer = host.Browser();
        var menu = await customer.GetFromJsonAsync<OnlineMenuResponse>(
            $"/api/public/r/{shop.Slug}/bootstrap"
        );
        Assert.False(menu!.Restaurant.DineInEnabled);
        await AssertErrorAsync(
            await AcceptAsync(staff, request.Id, 10),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        var response = await AcceptAsync(staff, request.Id, 75);
        var active = (await response.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!;
        Assert.Equal(Noon.AddMinutes(75), active.EstimatedAt);
        var id = active.SessionId;
        await AssertErrorAsync(
            await PostAsync(
                staff,
                $"/api/owner/sessions/{id}/checkout",
                new { expectedBillVersion = 1, confirmedTotalCents = 2400 }
            ),
            HttpStatusCode.Forbidden,
            "FORBIDDEN"
        );
        await AssertErrorAsync(
            await PostAsync(
                owner,
                $"/api/owner/sessions/{id}/checkout",
                new { expectedBillVersion = 1, confirmedTotalCents = 2400 }
            ),
            HttpStatusCode.Conflict,
            "ONLINE_ORDER_AUTO_CLOSURE"
        );
        await AssertErrorAsync(
            await PostAsync(staff, $"/api/staff/sessions/{id}/handover", new { }),
            HttpStatusCode.Conflict,
            "ONLINE_ORDER_AUTO_CLOSURE"
        );
        host.Clock.Advance(TimeSpan.FromMinutes(75) - TimeSpan.FromSeconds(1));
        await ScanAsync(host);
        Assert.Single((await ActiveAsync(staff)).Items);
        host.Clock.Advance(TimeSpan.FromSeconds(1));
        await SetDineInAsync(shop, true);
        await ScanAsync(host);
        Assert.Single((await ActiveAsync(staff)).Items);
        await SetDineInAsync(shop, false);
        await Task.WhenAll(ScanAsync(host), ScanAsync(host));
        var bill = await HistoryAsync(staff, id);
        Assert.Equal(bill, await HistoryAsync(owner, id));
        Assert.Equal(
            ("AUTO_CLOSED", 0, 1),
            (bill.CloseReason, bill.NewItemCount, bill.BillVersion)
        );
        Assert.Equal(active.EstimatedAt, bill.ClosedAt);
        Assert.Contains(
            (
                await staff.GetFromJsonAsync<HistoryPage>(
                    "/api/staff/history?closeReason=AUTO_CLOSED"
                )
            )!.Items,
            b => b.SessionId == id
        );
        Assert.Empty((await ActiveAsync(staff)).Items);
        var status = await customer.GetFromJsonAsync<OnlineOrderStatusResponse>(
            $"/api/public/online-orders/{request.StatusToken}"
        );
        Assert.False(status!.Restaurant.DineInEnabled);
        Assert.Equal("AUTO_CLOSED", status.CloseReason);
        await using var read = database.CreateContext();
        var order = await read
            .Orders.Include(o => o.Items)
            .SingleAsync(o => o.DiningSessionId == id);
        Assert.Equal(OrderStatus.Processed, order.Status);
        Assert.Equal(bill.ClosedAt, order.ProcessedAt);
        var item = Assert.Single(order.Items);
        Assert.Equal(
            (OrderItemStatus.Ready, bill.ClosedAt, bill.ClosedAt),
            (item.Status, item.ReadyAt, item.ServedAt)
        );
    }

    [Fact]
    public async Task Reservation_NoLeadTime_KeepsNoShowOwnerOnly()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        await SetDineInAsync(shop, false);
        var request = OnlineTestData.Request(shop.RestaurantId, Noon, 1, shop.Dish.Id);
        request.RequestedPickupAt = Noon.AddMinutes(60);
        await using (var db = database.CreateContext())
        {
            db.Add(request);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        await AssertErrorAsync(
            await AcceptAsync(staff, request.Id, 15),
            HttpStatusCode.BadRequest,
            "VALIDATION_FAILED"
        );
        Assert.Null(Assert.Single((await PendingAsync(staff)).Items).AvailablePreparationMinutes);
        var response = await PostAsync(
            staff,
            $"/api/staff/online/requests/{request.Id}/accept",
            new { }
        );
        var active = (await response.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!;
        Assert.Null(active.KitchenStartsAt);
        Assert.False(active.AwaitingPreparation);
        Assert.Equal(request.RequestedPickupAt, active.EstimatedAt);
        var id = active.SessionId;
        Task<HttpResponseMessage> NoShow(HttpClient client) =>
            PostAsync(
                client,
                $"/api/owner/sessions/{id}/close-no-show",
                new
                {
                    expectedBillVersion = 1,
                    confirmedTotalCents = 2400,
                    noShowConfirmed = true,
                }
            );
        host.Clock.Advance(TimeSpan.FromMinutes(40));
        await AssertErrorAsync(await NoShow(staff), HttpStatusCode.Forbidden, "FORBIDDEN");
        var bill = await BillAsync(await NoShow(owner));
        Assert.Equal(
            ("NO_SHOW", 0, 2400L),
            (bill.CloseReason, bill.NewItemCount, bill.TotalAmountCents)
        );
        host.Clock.Advance(TimeSpan.FromHours(1));
        await ScanAsync(host);
        Assert.Equal("NO_SHOW", (await HistoryAsync(staff, id)).CloseReason);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task AutoClose_Prepaid_RefundsCancelledLinesAndVoidsLastImmediately(
        bool cancelAll,
        bool cancelReservation
    )
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        await SetDineInAsync(shop, false);
        var request = OnlineTestData.Request(
            shop.RestaurantId,
            Noon.AddMinutes(-2),
            1,
            shop.Dish.Id
        );
        request.Lines.Add(OnlineTestData.Line(shop.Dish.Id, 600, 1));
        request.ItemsTotalCents += 600;
        PayOnline(request, true);
        var session = OnlineTestData.Accept(request, Noon, true);
        if (cancelReservation)
            request.RequestedPickupAt = request.EstimatedAt;
        session.OnlinePaidCents = request.PaymentAmountCents;
        request.CapturedAt = Noon;
        await using (var db = database.CreateContext())
        {
            db.AddRange(request, session);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        var order = session.Orders.Single();
        var line = order.Items.Single(i => i.Quantity == 1);
        var cancel = await PostAsync(
            staff,
            $"/api/staff/orders/{order.Id}/items/{line.Id}/cancel",
            new { }
        );
        Assert.Equal(HttpStatusCode.OK, cancel.StatusCode);
        if (cancelReservation)
        {
            var path = $"/api/staff/online/sessions/{session.Id}/cancel-reservation";
            var body = new { reason = "SOLD_OUT" };
            Assert.Equal(HttpStatusCode.NoContent, (await PostAsync(staff, path, body)).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await PostAsync(staff, path, body)).StatusCode);
            await SetDineInAsync(shop, true);
            Assert.Equal(
                HttpStatusCode.NoContent,
                (await PostAsync(staff, path, new { reason = "CUSTOMER_REQUEST" })).StatusCode
            );
            await using (var db = database.CreateContext())
                Assert.Equal(
                    ReservationCancelReason.SoldOut,
                    (
                        await db.DiningSessions.SingleAsync(s => s.Id == session.Id)
                    ).ReservationCancelReason
                );
            var cancelled = await HistoryAsync(staff, session.Id);
            Assert.Equal(
                ("VOIDED", 2, 3),
                (cancelled.CloseReason, cancelled.CancelledItemCount, cancelled.BillVersion)
            );
            Assert.Equal(3000, cancelled.Online!.Payment!.RefundCents);
            return;
        }
        if (cancelAll)
        {
            var remaining = order.Items.Single(i => i.Id != line.Id);
            var last = await PostAsync(
                staff,
                $"/api/staff/orders/{order.Id}/items/{remaining.Id}/cancel",
                new { }
            );
            Assert.Equal(HttpStatusCode.OK, last.StatusCode);
            var voided = await HistoryAsync(staff, session.Id);
            Assert.Equal(
                ("VOIDED", 2, 0),
                (voided.CloseReason, voided.CancelledItemCount, voided.NewItemCount)
            );
            Assert.Equal(3000, voided.Online!.Payment!.RefundCents);
            return;
        }
        host.Clock.Advance(TimeSpan.FromMinutes(21));
        await ScanAsync(host);
        var bill = await HistoryAsync(staff, session.Id);
        Assert.Equal((1, 0, 2), (bill.CancelledItemCount, bill.NewItemCount, bill.BillVersion));
        Assert.Equal(600, bill.Online!.Payment!.RefundCents);
    }

    [Fact]
    public async Task AutoClose_Delivery_UsesCouponAndCorrectedFeeAndPreservesReadyTime()
    {
        using var host = new AccountTestHost(database);
        host.Clock.Set(MondayNoon);
        var shop = await OnlineTestData.SeedShopAsync(database);
        await SetDineInAsync(shop, false);
        var request = Delivery(shop, Noon, 1);
        request.CouponCode = "SALE";
        request.CouponPercentOff = 10;
        request.Lines.Add(OnlineTestData.Line(shop.Dish.Id, 600, 1));
        request.ItemsTotalCents += 600;
        await using (var db = database.CreateContext())
        {
            db.DeliveryTiers.Add(
                new DeliveryTier
                {
                    RestaurantId = shop.RestaurantId,
                    MaxMeters = 4000,
                    FeeCents = 300,
                }
            );
            db.Add(request);
            await db.SaveChangesAsync();
        }
        using var staff = await OnlineTestData.LoginAsync(host, shop.Staff);
        using var owner = await OnlineTestData.LoginAsync(host, shop.Owner);
        var response = await AcceptAsync(staff, request.Id, 15, 300, 4000);
        var id = (await response.Content.ReadFromJsonAsync<OnlineActiveOrderResponse>())!.SessionId;
        var page = await staff.GetFromJsonAsync<BillPage>($"/api/staff/sessions/{id}/bill");
        var order = page!.Orders.Single();
        var first = order.Items.First();
        await AssertErrorAsync(
            await PostAsync(staff, $"/api/staff/orders/{order.Id}/items/{first.Id}/ready", new { }),
            HttpStatusCode.Conflict,
            "ONLINE_ORDER_AUTO_CLOSURE"
        );
        // An existing ready line from before automatic closure keeps its timestamp.
        await using (var db = database.CreateContext())
            await db
                .OrderItems.Where(i => i.Id == first.Id)
                .ExecuteUpdateAsync(u =>
                    u.SetProperty(i => i.Status, OrderItemStatus.Ready)
                        .SetProperty(i => i.ReadyAt, Noon)
                );
        await BillAsync(
            await FeeAsync(owner, id, new { expectedBillVersion = 1, deliveryFeeCents = 200 })
        );
        host.Clock.Advance(TimeSpan.FromMinutes(16));
        await ScanAsync(host);
        var bill = await HistoryAsync(staff, id);
        Assert.Equal(
            ("AUTO_CLOSED", 2900L, 0),
            (bill.CloseReason, bill.TotalAmountCents, bill.NewItemCount)
        );
        await using var read = database.CreateContext();
        var lines = await read.OrderItems.Where(i => i.OrderId == order.Id).ToArrayAsync();
        Assert.Equal(Noon, lines.Single(i => i.Id == first.Id).ReadyAt);
        Assert.Equal(bill.ClosedAt, lines.Single(i => i.Id != first.Id).ReadyAt);
        Assert.All(lines, line => Assert.Equal(bill.ClosedAt, line.ServedAt));
    }

    private static async Task<OnlinePendingPage> PendingAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<OnlinePendingPage>("/api/staff/online/pending"))!;

    private static async Task<OnlineActivePage> ActiveAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<OnlineActivePage>("/api/staff/online/active"))!;

    private static Task<HttpResponseMessage> AcceptAsync(
        HttpClient client,
        Guid id,
        int minutes,
        long? fee = null,
        int? band = null
    ) =>
        PostAsync(
            client,
            $"/api/staff/online/requests/{id}/accept",
            new
            {
                estimatedMinutes = minutes,
                deliveryFeeCents = fee,
                deliveryTierMaxMeters = band,
            }
        );

    // A delivery request of two ramen at 12 € (24 € of items) submitted at submittedAt.
    private static OnlineRequest Delivery(OnlineShop shop, DateTime submittedAt, int number)
    {
        var request = OnlineTestData.Request(shop.RestaurantId, submittedAt, number, shop.Dish.Id);
        request.Fulfillment = OnlineFulfillment.Delivery;
        request.DeliveryAddress = "Via Roma 1, Milano";
        request.DeliveryNotes = "Citofono 3";
        return request;
    }

    private static Task<HttpResponseMessage> RejectAsync(
        HttpClient client,
        Guid id,
        string? reason
    ) => PostAsync(client, $"/api/staff/online/requests/{id}/reject", new { reason });

    private sealed record Csrf(string Token);

    private static async Task<OnlineSubmissionResponse> SubmitAsync(
        HttpClient client,
        OnlineShop shop,
        Guid dishId,
        long price,
        Guid[] optionIds
    )
    {
        var csrf = (await client.GetFromJsonAsync<Csrf>("/api/public/csrf"))!.Token;
        var response = await PostAsync(
            client,
            $"/api/public/r/{shop.Slug}/requests",
            new
            {
                clientRequestId = Guid.NewGuid(),
                fulfillment = "PICKUP",
                customerName = "Marco Rossi",
                customerPhone = "+39 333 123 4567",
                items = new[] { new OrderLineInput(dishId, 2, price, null, optionIds) },
            },
            csrf
        );
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<OnlineSubmissionResponse>())!;
    }
}
