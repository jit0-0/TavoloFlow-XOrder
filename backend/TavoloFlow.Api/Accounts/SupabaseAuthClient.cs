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
    [property: JsonPropertyName("email")] string? Email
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
