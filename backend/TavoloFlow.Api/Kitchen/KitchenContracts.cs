using Microsoft.EntityFrameworkCore;
using TavoloFlow.Api.Common;
using TavoloFlow.Api.Entities;
using TavoloFlow.Api.Online;
using TavoloFlow.Api.Ordering;

namespace TavoloFlow.Api.Kitchen;

// TableLabel is set for dine-in, Online for pickup and delivery (Channel says which).
public sealed record KitchenOrderResponse(
    Guid Id,
    Guid SessionId,
    string Channel,
    string? TableLabel,
    OnlineTicketResponse? Online,
    string Status,
    DateTime CreatedAt,
    DateTime? ProcessedAt,
    string DefaultLanguage,
    long TotalAmountCents,
    long PayableAmountCents,
    OrderLineResponse[] Items,
    bool IsStaffPlaced,
    DateTime QueuedAt
);

// Keep the order and its lines for kitchen transitions. Project just the ticket fields
// so each joined item does not repeat the entire submitted order JSON.
internal sealed record KitchenOrderRow(
    Order Order,
    SessionChannel Channel,
    string? TableLabel,
    OnlineTicketResponse? Online
)
{
    public static IQueryable<KitchenOrderRow> Project(IQueryable<Order> orders) =>
        from order in orders.Include(o => o.Items)
        let session = order.DiningSession
        let request = session.OnlineRequest
        select new KitchenOrderRow(
            order,
            session.Channel,
            session.TableLabelSnapshot,
            request == null
                ? null
                : new OnlineTicketResponse(
                    request.Number,
                    request.CustomerName,
                    request.EstimatedAt!.Value,
                    request.RequestedPickupAt
                )
        );

    public KitchenOrderResponse Response() =>
        new(
            Order.Id,
            Order.DiningSessionId,
            ApiEnum.Text(Channel),
            TableLabel,
            Online,
            ApiEnum.Text(Order.Status),
            Order.CreatedAt,
            Order.ProcessedAt,
            Order.DefaultLanguageSnapshot,
            Order.TotalAmountCents,
            OrderResponse.Payable(Order),
            OrderLineResponse.ForOrder(Order),
            Order.IsStaffPlaced,
            Order.KitchenQueueAt
        );
}

// The watermark spans statuses and closed sessions. Only work reaching the kitchen advances it.
public sealed record KitchenPage(
    KitchenOrderResponse[] Items,
    string? NextCursor,
    long TotalCount,
    long PendingCount,
    DateTime? LatestQueuedAt
);

// OrderStatus is the whole order's: NEW while any of its lines is still in the kitchen, so the pass can
// hold an online order's handover until every dish is ready.
public sealed record PassItemResponse(
    Guid Id,
    Guid OrderId,
    string OrderStatus,
    Guid SessionId,
    string Channel,
    string? TableLabel,
    OnlineTicketResponse? Online,
    string DefaultLanguage,
    string? ItemCode,
    string? NameZh,
    string? NameIt,
    string? NameEn,
    int Quantity,
    string? Remark,
    OrderLineOptionResponse[] Options,
    DateTime ReadyAt,
    DateTime? ServedAt
)
{
    public static IQueryable<PassItemResponse> Project(IQueryable<OrderItem> items) =>
        from item in items
        let order = item.Order
        let session = order.DiningSession
        let request = session.OnlineRequest
        select new PassItemResponse(
            item.Id,
            item.OrderId,
            ApiEnum.Text(order.Status),
            order.DiningSessionId,
            ApiEnum.Text(session.Channel),
            session.TableLabelSnapshot,
            request == null
                ? null
                : new OnlineTicketResponse(
                    request.Number,
                    request.CustomerName,
                    request.EstimatedAt!.Value,
                    request.RequestedPickupAt
                ),
            order.DefaultLanguageSnapshot,
            item.ItemCodeSnapshot,
            item.NameZhSnapshot,
            item.NameItSnapshot,
            item.NameEnSnapshot,
            item.Quantity,
            item.Remark,
            OrderLineOptionResponse.ForOptions(item.OptionsSnapshot),
            item.ReadyAt!.Value,
            item.ServedAt
        );
}

// LatestReadyAt is the newest waiting item's ready time, restaurant-wide: it advances only when a dish is made ready.
public sealed record PassPage(
    PassItemResponse[] Items,
    string? NextCursor,
    long TotalCount,
    DateTime? LatestReadyAt
);

public sealed record HandoverResponse(Guid SessionId, int ServedCount);
