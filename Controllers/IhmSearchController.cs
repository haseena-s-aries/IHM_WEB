using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Mvc;

namespace Survery_Certification_App_Consume.Controllers
{
    /// <summary>
    /// Natural-language report search page. Read-only; the backend limits the
    /// results to what the signed-in user can already see.
    /// </summary>
    public class IhmSearchController : Controller
    {
        private readonly IHttpClientFactory _clientFactory;

        public IhmSearchController(IHttpClientFactory clientFactory)
        {
            _clientFactory = clientFactory;
        }

        public IActionResult Index(string? q = null)
        {
            var role = (HttpContext.Session.GetString("UserRole") ?? HttpContext.Session.GetString("RoleName") ?? "").Trim();
            bool Is(string r) => string.Equals(role, r, StringComparison.OrdinalIgnoreCase);
            ViewBag.IsClient = Is("Client");
            ViewBag.BackUrl = Is("Client") ? Url.Action("ClientDashboard", "Home")
                : Is("Admin") || Is("Manager") ? Url.Action("AdminDashboard", "Home")
                : Is("Surveyor") ? Url.Action("Index", "Home")
                : Url.Action("Dashboard", "Home");
            ViewBag.Query = q ?? "";
            return View();
        }

        [HttpPost]
        public async Task<IActionResult> Query()
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8);
            var json = await reader.ReadToEndAsync();
            const string unavailable = "The search is not available right now. Please try again.";
            try
            {
                var client = _clientFactory.CreateClient("ApiClient");
                var jwt = HttpContext.Session.GetString("JWT");
                if (!string.IsNullOrWhiteSpace(jwt))
                    client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", jwt);
                client.Timeout = TimeSpan.FromSeconds(90);
                using var response = await client.PostAsync("ihm-search", new StringContent(json, Encoding.UTF8, "application/json"));
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(response.StatusCode == System.Net.HttpStatusCode.Unauthorized
                        ? "Your session has expired. Please sign in again."
                        : string.IsNullOrWhiteSpace(body) || body.TrimStart().StartsWith("<") ? unavailable : body.Trim('"'));
                }
                return Content(body, "application/json");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                return Content(unavailable);
            }
        }
    }
}
