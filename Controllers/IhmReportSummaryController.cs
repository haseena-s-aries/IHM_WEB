using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using Survery_Certification_App_Consume.Filters;

namespace Survery_Certification_App_Consume.Controllers
{
    /// <summary>
    /// Survey summary page, separate from the IHM report. Everyone with access
    /// to the job can view it and download the PDF; only office and survey
    /// users can generate, edit and save it (clients do not see pending actions).
    /// </summary>
    public class IhmReportSummaryController : Controller
    {
        private readonly IHttpClientFactory _clientFactory;

        public IhmReportSummaryController(IHttpClientFactory clientFactory)
        {
            _clientFactory = clientFactory;
        }

        public IActionResult Index(int jobId)
        {
            if (jobId <= 0) return RedirectToAction("Index", "Home");
            ViewBag.JobId = jobId;
            var role = HttpContext.Session.GetString("UserRole") ?? HttpContext.Session.GetString("RoleName") ?? "";
            ViewBag.IsClient = string.Equals(role.Trim(), "Client", StringComparison.OrdinalIgnoreCase);
            return View();
        }

        [HttpGet]
        public Task<IActionResult> Data(int jobId) =>
            Forward(() => CreateApiClient().GetAsync($"ihm-survey/jobs/{jobId}/report-summary"),
                "The summary could not be loaded right now.");

        [HttpPost]
        [BlockClientAccess]
        public Task<IActionResult> Generate(int jobId)
        {
            var client = CreateApiClient();
            // The backend waits for the AI (up to its own limit) and then falls
            // back to a plain summary, so wait a little longer than that here.
            client.Timeout = TimeSpan.FromSeconds(170);
            return Forward(() => client.PostAsync($"ihm-survey/jobs/{jobId}/report-summary/generate", null),
                "The summary could not be generated right now. Please try again.");
        }

        [HttpPost]
        [BlockClientAccess]
        public async Task<IActionResult> Save(int jobId)
        {
            using var reader = new StreamReader(Request.Body, Encoding.UTF8);
            var json = await reader.ReadToEndAsync();
            return await Forward(() => CreateApiClient().PutAsync($"ihm-survey/jobs/{jobId}/report-summary",
                new StringContent(json, Encoding.UTF8, "application/json")), "The summary could not be saved right now.");
        }

        [HttpGet]
        public async Task<IActionResult> Pdf(int jobId, bool download = false)
        {
            try
            {
                var response = await CreateApiClient().GetAsync($"ihm-survey/jobs/{jobId}/report-summary/pdf");
                if (!response.IsSuccessStatusCode)
                {
                    var message = await response.Content.ReadAsStringAsync();
                    return StatusCode((int)response.StatusCode, string.IsNullOrWhiteSpace(message) ? "The PDF is not available." : message.Trim('"'));
                }
                var bytes = await response.Content.ReadAsByteArrayAsync();
                var name = response.Content.Headers.ContentDisposition?.FileNameStar
                           ?? response.Content.Headers.ContentDisposition?.FileName?.Trim('"')
                           ?? $"IHM_Summary_{jobId}.pdf";
                if (download) return File(bytes, "application/pdf", name);
                Response.Headers["Content-Disposition"] = $"inline; filename=\"{name}\"";
                return File(bytes, "application/pdf");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                return StatusCode(503, "The PDF is not available right now.");
            }
        }

        private async Task<IActionResult> Forward(Func<Task<HttpResponseMessage>> send, string unavailable)
        {
            try
            {
                using var response = await send();
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(string.IsNullOrWhiteSpace(body) ? unavailable : body.Trim('"'));
                }
                return Content(body, "application/json");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                return Content(unavailable);
            }
        }

        private HttpClient CreateApiClient()
        {
            var client = _clientFactory.CreateClient("ApiClient");
            var jwt = HttpContext.Session.GetString("JWT");
            if (!string.IsNullOrWhiteSpace(jwt))
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", jwt);
            return client;
        }
    }
}
