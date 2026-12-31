using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using TavoloFlow.Api.Common;

namespace TavoloFlow.Api.Accounts;

public sealed class SupabaseAuthOptions
{
    public string Url { get; set; } = "";
    public string SecretKey { get; set; } = "";
}

public sealed record SupabaseAuthUser(
    [property: JsonPropertyName("id")] Guid Id,
    [property: JsonPropertyName("email")] string? Email,
    [property: JsonPropertyName("email_confirmed_at")] DateTimeOffset? EmailConfirmedAt = null
);

public sealed record SupabaseProvisioningResult(
    [property: JsonPropertyName("supabase_restaurant_id")] Guid SupabaseRestaurantId,
    [property: JsonPropertyName("tavoloflow_restaurant_id")] Guid TavoloFlowRestaurantId,
    [property: JsonPropertyName("tavoloflow_user_id")] Guid TavoloFlowUserId,
    [property: JsonPropertyName("was_existing")] bool WasExisting
);

public sealed record SupabaseMembership(
    [property: JsonPropertyName("supabase_restaurant_id")] Guid SupabaseRestaurantId,
    [property: JsonPropertyName("tavoloflow_restaurant_id")] Guid TavoloFlowRestaurantId,
    [property: JsonPropertyName("tavoloflow_user_id")] Guid TavoloFlowUserId,
    [property: JsonPropertyName("membership_role")] string Role
);

// The browser proves the user's identity with a Supabase access token. This server-only client
// verifies that token with Auth, then resolves tenant membership through a service-role-only RPC.
public sealed class SupabaseAuthClient(HttpClient http, IOptions<SupabaseAuthOptions> options)
{
    private readonly SupabaseAuthOptions settings = options.Value;

    public async Task<SupabaseAuthUser?> GetUserAsync(
        string accessToken,
        CancellationToken cancellationToken
    )
    {
        EnsureConfigured();
        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            new Uri(new Uri(settings.Url.TrimEnd('/') + "/"), "auth/v1/user")
        );
        request.Headers.Add("apikey", settings.SecretKey);
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue(
            "Bearer",
            accessToken
        );

        using var response = await http.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken
        );
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            return null;
        if (!response.IsSuccessStatusCode)
            throw Unavailable();

        return await response.Content.ReadFromJsonAsync<SupabaseAuthUser>(
            cancellationToken: cancellationToken
        );
    }

    public async Task<IReadOnlyList<SupabaseMembership>> GetMembershipsAsync(
        Guid supabaseUserId,
        CancellationToken cancellationToken
    )
    {
        EnsureConfigured();
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            new Uri(
                new Uri(settings.Url.TrimEnd('/') + "/"),
                "rest/v1/rpc/oordering_resolve_memberships"
            )
        );
        // New sb_secret keys are API keys, not JWTs: send them only in the apikey header.
        request.Headers.Add("apikey", settings.SecretKey);
        request.Content = JsonContent.Create(new { p_user_id = supabaseUserId });

        using var response = await http.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken
        );
        if (!response.IsSuccessStatusCode)
            throw Unavailable();

        return await response.Content.ReadFromJsonAsync<List<SupabaseMembership>>(
                cancellationToken: cancellationToken
            ) ?? [];
    }


    public async Task<SupabaseProvisioningResult> ProvisionRestaurantAsync(
        Guid idempotencyKey,
        Guid supabaseUserId,
        Guid localRestaurantId,
        Guid localUserId,
        string name,
        string slug,
        string? phone,
        string? address,
        CancellationToken cancellationToken
    )
    {
        EnsureConfigured();
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            new Uri(
                new Uri(settings.Url.TrimEnd('/') + "/"),
                "rest/v1/rpc/oordering_provision_restaurant"
            )
        );
        request.Headers.Add("apikey", settings.SecretKey);
        request.Content = JsonContent.Create(new
        {
            p_idempotency_key = idempotencyKey,
            p_supabase_user_id = supabaseUserId,
            p_tavoloflow_restaurant_id = localRestaurantId,
            p_tavoloflow_user_id = localUserId,
            p_name = name,
            p_slug = slug,
            p_phone = phone,
            p_address = address,
        });

        using var response = await http.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken
        );
        if (response.IsSuccessStatusCode)
        {
            var rows = await response.Content.ReadFromJsonAsync<List<SupabaseProvisioningResult>>(
                cancellationToken: cancellationToken
            );
            if (rows is { Count: 1 })
                return rows[0];
            throw Unavailable();
        }

        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        var code = ReadPostgrestCode(body);
        if (code == "42501")
            throw new ApiException(
                StatusCodes.Status403Forbidden,
                "EMAIL_NOT_VERIFIED",
                "Verify your email address before creating a restaurant."
            );
        if (code == "23505")
            throw new ApiException(
                StatusCodes.Status409Conflict,
                "RESTAURANT_ALREADY_EXISTS",
                "This account or restaurant URL is already registered."
            );
        if (code == "22023")
            throw new ApiException(
                StatusCodes.Status409Conflict,
                "RESTAURANT_SETUP_CONFLICT",
                "This setup request was already used with different restaurant details. Retry with the original details."
            );
        throw Unavailable();
    }

    private static string? ReadPostgrestCode(string body)
    {
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(body);
            return document.RootElement.TryGetProperty("code", out var code)
                ? code.GetString()
                : null;
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private void EnsureConfigured()
    {
        if (
            !Uri.TryCreate(settings.Url, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps
            || string.IsNullOrWhiteSpace(settings.SecretKey)
        )
        {
            throw Unavailable();
        }
    }

    private static ApiException Unavailable() =>
        new(
            StatusCodes.Status503ServiceUnavailable,
            "AUTH_PROVIDER_UNAVAILABLE",
            "Restaurant sign-in is temporarily unavailable."
        );
}
