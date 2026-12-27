using System.Net;
using System.Text.Json;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;
using WebPushSubscription = Lib.Net.Http.WebPush.PushSubscription;

namespace TavoloFlow.Api.Push;

public sealed record PushDevice(
    Guid Id,
    string Endpoint,
    string P256dh,
    string Auth,
    string Language
);

public sealed class WebPushDelivery(
    PushKeys keys,
    IHttpClientFactory httpClients,
    TimeProvider clock,
    ILogger<WebPushDelivery> logger
)
{
    public const string HttpClientName = "push";

    // Both senders use this singleton and the same VAPID key. Bound the number of origins
    // because some push services accept subscriptions on different subdomains.
    private const int MaxOrigins = 128;
    private readonly Dictionary<string, VapidToken> tokens = new();
    private readonly Lock signing = new();

    private void PrepareToken(VapidAuthentication vapid, string endpoint)
    {
        var origin = new Uri(endpoint).GetLeftPart(UriPartial.Authority);
        lock (signing)
        {
            if (tokens.TryGetValue(origin, out var cached) && cached.RefreshAt > clock.GetUtcNow())
            {
                vapid.TokenCache = cached;
                return;
            }

            // Apple asks for at most one refresh per hour. The library separates Get and Put,
            // so finish signing once under the lock, before encryption or any network I/O.
            var token = new VapidToken(origin);
            vapid.TokenCache = token;
            _ = vapid.GetVapidSchemeAuthenticationHeaderValueParameter(origin);
            if (cached is null && tokens.Count >= MaxOrigins)
                tokens.Remove(tokens.MinBy(pair => pair.Value.RefreshAt).Key);
            tokens[origin] = token;
        }
    }

    // Each send keeps its original token even if another send refreshes the cache meanwhile.
    private sealed class VapidToken(string origin) : IVapidTokenCache
    {
        private string? value;
        public DateTimeOffset RefreshAt { get; private set; }

        public string? Get(string audience) => audience == origin ? value : null;

        public void Put(string audience, DateTimeOffset expiration, string token)
        {
            if (audience != origin)
                return;
            value = token;
            // JWT exp is expressed in whole seconds.
            RefreshAt = DateTimeOffset
                .FromUnixTimeSeconds(expiration.ToUnixTimeSeconds())
                .AddMinutes(-5);
        }
    }

    public async Task<Guid[]> SendAsync<T>(
        PushDevice[] devices,
        Func<PushDevice, T> payload,
        int ttl,
        CancellationToken ct
    )
    {
        var gone = await Task.WhenAll(
            devices.Select(device => SendAsync(device, payload(device), ttl, ct))
        );
        return gone.OfType<Guid>().ToArray();
    }

    private async Task<Guid?> SendAsync<T>(
        PushDevice device,
        T payload,
        int ttl,
        CancellationToken ct
    )
    {
        try
        {
            var subscription = new WebPushSubscription { Endpoint = device.Endpoint };
            subscription.SetKey(PushEncryptionKeyName.P256DH, device.P256dh);
            subscription.SetKey(PushEncryptionKeyName.Auth, device.Auth);
            var message = new PushMessage(
                JsonSerializer.Serialize(payload, JsonSerializerOptions.Web)
            )
            {
                TimeToLive = ttl,
                Urgency = PushMessageUrgency.High,
            };
            using var vapid = new VapidAuthentication(keys.PublicKey!, keys.PrivateKey!)
            {
                Subject = keys.Subject,
            };
            PrepareToken(vapid, device.Endpoint);
            var client = new PushServiceClient(httpClients.CreateClient(HttpClientName))
            {
                DefaultAuthentication = vapid,
                DefaultAuthenticationScheme = VapidAuthenticationScheme.Vapid,
                AutoRetryAfter = false,
            };
            await client.RequestPushMessageDeliveryAsync(subscription, message, ct);
        }
        catch (PushServiceClientException error)
            when (error.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
        {
            return device.Id;
        }
        catch (PushServiceClientException error)
        {
            logger.LogWarning("Push service answered {Status}.", (int)error.StatusCode);
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Push delivery failed: {Error}.", error.GetType().Name);
        }
        return null;
    }
}
