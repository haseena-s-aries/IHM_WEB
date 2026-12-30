using Microsoft.AspNetCore.Mvc;
using Newtonsoft.Json;
using Survery_Certification_App_Consume.Filters;
using Survery_Certification_App_Consume.Models;
using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
namespace Survery_Certification_App_Consume.Controllers
{
    [BlockClientAccess]
    public class SurveyJobsController : Controller
    {
        private readonly IHttpClientFactory _clientFactory;
        private readonly ILogger<SurveyJobsController> _logger;

        public SurveyJobsController(
            IHttpClientFactory clientFactory,
            ILogger<SurveyJobsController> logger)
        {
            _clientFactory = clientFactory;
            _logger = logger;
        }

        private async Task<SurveyJobsPageViewModel> BuildSurveyJobsModel(
            string surveyType,
            string? ihmCompletionFilter = null,
            string? jobCompletionFilter = null)
        {
            var model = new SurveyJobsPageViewModel
            {
                SurveyType = surveyType,
                IhmCompletionFilter = surveyType == "IHM Survey" ? ihmCompletionFilter : null
            };

            var role = HttpContext.Session.GetString("UserRole") ?? "";
            var userId = HttpContext.Session.GetInt32("UserId") ?? 0;

            model.IsAdmin = role.Equals("Admin", StringComparison.OrdinalIgnoreCase) ||
                            role.Equals("Manager", StringComparison.OrdinalIgnoreCase);

            try
            {
                var loadTimer = Stopwatch.StartNew();
                var client = CreateApiClient();

                var apiModuleType = surveyType == "IHM Survey" ? "IhmSurvey" : "ExSurvey";

                var jobsUrl = model.IsAdmin
                    ? $"survey/jobs?moduleType={Uri.EscapeDataString(apiModuleType)}"
                    : $"survey/jobs?moduleType={Uri.EscapeDataString(apiModuleType)}&assignedSurveyorUserId={userId}";
                if (!string.IsNullOrWhiteSpace(ihmCompletionFilter) && surveyType == "IHM Survey")
                    jobsUrl += $"&ihmCompletionFilter={Uri.EscapeDataString(ihmCompletionFilter)}";
                if (!string.IsNullOrWhiteSpace(jobCompletionFilter) && surveyType != "IHM Survey")
                    jobsUrl += $"&jobCompletionFilter={Uri.EscapeDataString(jobCompletionFilter)}";

                model.Jobs = await GetAsync<List<SurveyJobDto>>(client, jobsUrl) ?? new();

                if (surveyType == "IHM Survey" && model.Jobs.Count > 0)
                {
                    var jobData = await Task.WhenAll(model.Jobs.Select(async job =>
                    {
                        var areasTask = GetAsync<List<IhmAreaOptionDto>>(
                            client,
                            $"ihm-survey/jobs/{job.Id}/areas-with-checkpoints");
                        var attachmentsTask = GetAsync<List<IhmLayoutAttachmentDto>>(
                            client,
                            $"ihm-survey/jobs/{job.Id}/layout-attachments");

                        await Task.WhenAll(areasTask, attachmentsTask);
                        return (
                            job.Id,
                            Areas: areasTask.Result ?? new List<IhmAreaOptionDto>(),
                            Attachments: attachmentsTask.Result ?? new List<IhmLayoutAttachmentDto>()
                        );
                    }));

                    foreach (var item in jobData)
                    {
                        model.AreasByJob[item.Id] = item.Areas;
                        model.LayoutAttachmentsByJob[item.Id] = item.Attachments;
                    }
                }

                if (model.IsAdmin)
                {
                    model.Vessels = await GetAsync<List<VesselDto>>(client, "vessels") ?? new();
                    model.Surveyors = await GetAsync<List<SurveyorOptionDto>>(client, "User/surveyors") ?? new();
                    model.Managers = await GetAsync<List<SurveyorOptionDto>>(client, "User/managers") ?? new();
                }

                loadTimer.Stop();
                _logger.LogInformation(
                    "Survey jobs page loaded. SurveyType={SurveyType}, Jobs={JobCount}, IsAdmin={IsAdmin}, ElapsedMs={ElapsedMs}",
                    surveyType,
                    model.Jobs.Count,
                    model.IsAdmin,
                    loadTimer.ElapsedMilliseconds);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to build survey jobs page. SurveyType={SurveyType}", surveyType);
                model.ErrorMessage = ex.Message;
            }

            return model;
        }


        public async Task<IActionResult> Ihm(string? ihmCompletionFilter = null)
        {
            var model = await BuildSurveyJobsModel("IHM Survey", ihmCompletionFilter);
            return View("Index", model);
        }


        public async Task<IActionResult> Ex(string? jobCompletionFilter = null)
        {
            var model = await BuildSurveyJobsModel("EX Survey", jobCompletionFilter: jobCompletionFilter);
            return View("Index", model);
        }

        public async Task<IActionResult> Index(
            string surveyType = "IHM Survey",
            string? ihmCompletionFilter = null)
        {
            var model = new SurveyJobsPageViewModel
            {
                SurveyType = surveyType,
                IhmCompletionFilter = surveyType == "IHM Survey" ? ihmCompletionFilter : null
            };
            var role = HttpContext.Session.GetString("UserRole") ?? "";
            var userId = HttpContext.Session.GetInt32("UserId") ?? 0;

            model.IsAdmin = role.Equals("Admin", StringComparison.OrdinalIgnoreCase) ||
                            role.Equals("Manager", StringComparison.OrdinalIgnoreCase);

            try
            {
                var client = CreateApiClient();

                var apiModuleType = surveyType == "IHM Survey" ? "IhmSurvey" : "ExSurvey";

                var jobsUrl = model.IsAdmin
                    ? $"survey/jobs?moduleType={Uri.EscapeDataString(apiModuleType)}"
                    : $"survey/jobs?moduleType={Uri.EscapeDataString(apiModuleType)}&assignedSurveyorUserId={userId}";
                if (!string.IsNullOrWhiteSpace(ihmCompletionFilter) && surveyType == "IHM Survey")
                    jobsUrl += $"&ihmCompletionFilter={Uri.EscapeDataString(ihmCompletionFilter)}";

                model.Jobs = await GetAsync<List<SurveyJobDto>>(client, jobsUrl) ?? new();

                if (model.IsAdmin)
                {
                    model.Vessels = await GetAsync<List<VesselDto>>(client, "vessels") ?? new();
                    model.Surveyors = await GetAsync<List<SurveyorOptionDto>>(client, "User/surveyors") ?? new();
                    model.Managers = await GetAsync<List<SurveyorOptionDto>>(client, "User/managers") ?? new();
                }
            }
            catch (Exception ex)
            {
                model.ErrorMessage = ex.Message;
            }

            return View(model);
        }
      
        public async Task<IActionResult> Work(int jobId, string surveyType = "IHM Survey", string? ihmCompletionFilter = null)
        {
            try
            {
                var client = CreateApiClient();
                var response = await client.GetAsync($"survey/jobs/{jobId}");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    TempData["ErrorMessage"] = "Failed to load survey job: " + body;
                    return RedirectToAction(surveyType == "IHM Survey" ? "Ihm" : "Ex", new { ihmCompletionFilter });
                }

                var job = JsonConvert.DeserializeObject<SurveyJobDto>(body);
                if (job == null)
                {
                    TempData["ErrorMessage"] = "Survey job not found.";
                    return RedirectToAction(surveyType == "IHM Survey" ? "Ihm" : "Ex", new { ihmCompletionFilter });
                }

                ViewBag.SurveyType = surveyType;
                ViewBag.IhmCompletionFilter = surveyType == "IHM Survey" ? ihmCompletionFilter : null;

                if (surveyType == "IHM Survey")
                {
                    var areas = await GetAsync<List<IhmAreaOptionDto>>(
                        client,
                        $"ihm-survey/jobs/{jobId}/areas-with-checkpoints"
                    ) ?? new List<IhmAreaOptionDto>();

                    var checkpoints = areas.SelectMany(x => x.Checkpoints ?? new List<IhmCheckpointOptionDto>()).ToList();

                    var total = checkpoints.Count;
                    var totalVisuals = checkpoints.Count(x => x.IsVisual);
                    var totalSamples = checkpoints.Count(x => x.IsSample);
                    var audited = checkpoints.Count(x => x.IsAudited);

                    ViewBag.Total = total;
                    ViewBag.TotalVisuals = totalVisuals;
                    ViewBag.TotalSamples = totalSamples;
                    ViewBag.Audited = audited;
                    ViewBag.AreaCount = areas.Count;
                }
                else
                {
                    var summary = await GetAsync<ExSurveySummaryDto>(
                        client,
                        $"ex-survey/jobs/{jobId}/summary"
                    );

                    ViewBag.TotalVisuals = summary?.EquipmentCount ?? 0;
                    ViewBag.TotalSamples = summary?.DefectCount ?? 0;
                    ViewBag.Audited = summary?.CompletedChecklistCount ?? 0;
                    ViewBag.AreaCount = 0;
                    ViewBag.ExSummary = summary;
                }

                if (job.VesselId.HasValue)
                {
                    ViewBag.Vessel = await GetAsync<VesselDto>(
                        client,
                        $"vessels/{job.VesselId.Value}"
                    );
                }

                return View(job);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = ex.Message;
                return RedirectToAction(surveyType == "IHM Survey" ? "Ihm" : "Ex", new { ihmCompletionFilter });
            }
        }
        public async Task<IActionResult> VesselInfo(int jobId, string? ihmCompletionFilter = null, string? returnUrl = null)
        {
            try
            {
                var client = CreateApiClient();
                var job = await GetAsync<SurveyJobDto>(client, $"survey/jobs/{jobId}");

                if (job == null || !job.VesselId.HasValue)
                {
                    TempData["ErrorMessage"] = "Vessel information not found.";
                    return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
                }

                var vessel = await GetAsync<VesselDto>(client, $"vessels/{job.VesselId.Value}");
                if (vessel == null)
                {
                    TempData["ErrorMessage"] = "Vessel information not found.";
                    return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
                }

                ViewBag.JobId = jobId;
                ViewBag.IhmCompletionFilter = ihmCompletionFilter;
                ViewBag.ReturnUrl = SafeIhmJobReturnUrl(returnUrl, jobId, ihmCompletionFilter);
                return View(vessel);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Failed to load vessel information: " + ex.Message;
                return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
            }
        }

        public async Task<IActionResult> SurveyAreas(int jobId, string? ihmCompletionFilter = null, string? returnUrl = null)
        {
            try
            {
                var client = CreateApiClient();

                var job = await GetAsync<SurveyJobDto>(client, $"survey/jobs/{jobId}");
                var areas = await GetAsync<List<IhmAreaOptionDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/areas-with-checkpoints"
                ) ?? new List<IhmAreaOptionDto>();

                ViewBag.Job = job;
                ViewBag.JobId = jobId;
                ViewBag.IhmCompletionFilter = ihmCompletionFilter;
                ViewBag.ReturnUrl = BuildIhmJobReturnUrl(jobId, ihmCompletionFilter);
                return View(areas);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Failed to load survey areas: " + ex.Message;
                return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
            }
        }

        public async Task<IActionResult> AreaCheckpoints(int jobId, int areaId, string? ihmCompletionFilter = null, string? returnUrl = null)
        {
            try
            {
                var client = CreateApiClient();

                var job = await GetAsync<SurveyJobDto>(client, $"survey/jobs/{jobId}");
                var areas = await GetAsync<List<IhmAreaOptionDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/areas-with-checkpoints"
                ) ?? new List<IhmAreaOptionDto>();

                var area = areas.FirstOrDefault(x => x.Id == areaId);
                if (area == null)
                {
                    TempData["ErrorMessage"] = "Survey area not found.";
                    return RedirectToAction("SurveyAreas", new { jobId });
                }

                var attachments = await GetAsync<List<IhmLayoutAttachmentDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/layout-attachments"
                ) ?? new List<IhmLayoutAttachmentDto>();

                var areaLayouts = attachments
                    .Where(x =>
                        string.Equals(x.Target, "common", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(x.Target, "machinery", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(x.Target, areaId.ToString(), StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(x.Target, area.AreaName, StringComparison.OrdinalIgnoreCase))
                    .ToList();

                var areaLayout = areaLayouts.FirstOrDefault(x =>
                    string.Equals(x.Target, areaId.ToString(), StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(x.Target, area.AreaName, StringComparison.OrdinalIgnoreCase));

                var commonLayout = areaLayouts.FirstOrDefault(x =>
                    string.Equals(x.Target, "common", StringComparison.OrdinalIgnoreCase));

                var machineryLayout = areaLayouts.FirstOrDefault(x =>
                    string.Equals(x.Target, "machinery", StringComparison.OrdinalIgnoreCase) &&
                    (x.AssignedAreaIds ?? string.Empty)
                        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                        .Any(id => string.Equals(id, areaId.ToString(), StringComparison.OrdinalIgnoreCase)));

                // Priority: explicit area layout, assigned Machinery layout,
                // then the common GA layout. Machinery must still work when GA
                // has never been uploaded.
                area.LayoutFilePath = areaLayout?.FilePath
                    ?? machineryLayout?.FilePath
                    ?? commonLayout?.FilePath;

                // Keep the area page consistent with the API's final fallback
                // resolver. This also covers older attachment rows whose target
                // metadata may not have been returned by layout-attachments.
                if (string.IsNullOrWhiteSpace(area.LayoutFilePath))
                {
                    var applicable = await GetAsync<List<IhmLayoutAttachmentDto>>(
                        client,
                        $"ihm-survey/jobs/{jobId}/areas/{areaId}/layouts") ?? new List<IhmLayoutAttachmentDto>();
                    area.LayoutFilePath = applicable.FirstOrDefault()?.FilePath;
                }

                ViewBag.Job = job;
                ViewBag.JobId = jobId;
                ViewBag.Layouts = areaLayouts;
                ViewBag.ApiRoot = (client.BaseAddress?.ToString() ?? "")
                    .Replace("/api/", "/")
                    .Replace("/api", "")
                    .TrimEnd('/');
                ViewBag.IhmCompletionFilter = ihmCompletionFilter;
                ViewBag.ReturnUrl = SafeSurveyAreasReturnUrl(returnUrl, jobId, ihmCompletionFilter);
                return View(area);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Failed to load checkpoints: " + ex.Message;
                return RedirectToAction("SurveyAreas", new { jobId });
            }
        }
        [HttpPost]
        public async Task<IActionResult> AutoMapLayoutMarkers([FromBody] AutoMapLayoutMarkersRequest request)
        {
            try
            {
                var client = CreateApiClient();
                var userId = HttpContext.Session.GetInt32("UserId") ?? 0;

                var payload = new
                {
                    areaId = request.AreaId,
                    imagePath = request.ImagePath,
                    userId
                };

                var response = await client.PostAsync(
                    $"ihm-survey/jobs/{request.JobId}/layouts/auto-map-markers",
                    new StringContent(
                        JsonConvert.SerializeObject(payload),
                        Encoding.UTF8,
                        "application/json"
                    )
                );

                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(body, "application/json");
                }

                return Content(body, "application/json");
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }
        [HttpGet]
        public async Task<IActionResult> GetIhmMarkers(int jobId)
        {
            try
            {
                var client = CreateApiClient();
                var markers = await GetAsync<List<IhmImageMarkerDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/markers"
                ) ?? new List<IhmImageMarkerDto>();

                return Json(markers);
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }

        [HttpGet]
        public async Task<IActionResult> GetMarkedImageStatus(int jobId)
        {
            try
            {
                var client = CreateApiClient();
                var response = await client.GetAsync($"ihm-survey/jobs/{jobId}/marked-images/status");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning(
                        "Unable to check marked image status for job {JobId}. API returned {StatusCode}: {Body}",
                        jobId,
                        (int)response.StatusCode,
                        body);

                    return Json(new
                    {
                        jobId,
                        items = Array.Empty<object>(),
                        statusUnavailable = true,
                        message = "Marked image status is not available yet."
                    });
                }

                return Content(body, "application/json");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Unable to check marked image status for job {JobId}.", jobId);
                return Json(new
                {
                    jobId,
                    items = Array.Empty<object>(),
                    statusUnavailable = true,
                    message = "Marked image status is not available yet."
                });
            }
        }

        [HttpPost]
        public async Task<IActionResult> DeleteIhmMarker(int markerId)
        {
            try
            {
                var client = CreateApiClient();
                var response = await client.DeleteAsync($"ihm-survey/markers/{markerId}");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(body);
                }

                return Ok();
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }

        [HttpPost]
        public async Task<IActionResult> SaveIhmMarker([FromBody] SaveIhmMarkerRequest request)
        {
            try
            {
                var client = CreateApiClient();
                var userId = HttpContext.Session.GetInt32("UserId") ?? 0;

                var payload = new
                {
                    surveyJobId = request.SurveyJobId,
                    ihmAreaId = request.IhmAreaId,
                    ihmCheckpointId = request.IhmCheckpointId,
                    imagePath = request.ImagePath,
                    xPercent = request.XPercent,
                    yPercent = request.YPercent,
                    notes = request.Notes,
                    source = request.Source,
                    suppressRender = request.SuppressRender,
                    isManualForExistingImage = request.IsManualForExistingImage,
                    createdByUserId = userId
                };

                var response = await client.PostAsync(
                    "ihm-survey/markers",
                    new StringContent(
                        JsonConvert.SerializeObject(payload),
                        Encoding.UTF8,
                        "application/json"
                    )
                );

                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(body, "application/json");
                }

                return Content(body, "application/json");
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }
        public async Task<IActionResult> CheckpointDetail(int jobId, int areaId, int checkpointId)
        {
            try
            {
                var client = CreateApiClient();

                var areas = await GetAsync<List<IhmAreaOptionDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/areas-with-checkpoints"
                ) ?? new List<IhmAreaOptionDto>();

                var area = areas.FirstOrDefault(x => x.Id == areaId);
                if (area == null)
                {
                    TempData["ErrorMessage"] = "Survey area not found.";
                    return RedirectToAction("SurveyAreas", new { jobId });
                }
                var attachments = await GetAsync<List<IhmLayoutAttachmentDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/layout-attachments"
                ) ?? new List<IhmLayoutAttachmentDto>();

                var gaLayout = attachments.FirstOrDefault(x =>
                    string.Equals(x.Target, "common", StringComparison.OrdinalIgnoreCase));
                var machineryLayout = attachments.FirstOrDefault(x =>
                    string.Equals(x.Target, "machinery", StringComparison.OrdinalIgnoreCase) &&
                    (x.AssignedAreaIds ?? string.Empty)
                        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                        .Any(id => string.Equals(id, areaId.ToString(), StringComparison.OrdinalIgnoreCase)));

                // Checkpoint detail must use the assigned Machinery layout when
                // GA is unavailable. GA remains the final fallback.
                area.LayoutFilePath = machineryLayout?.FilePath ?? gaLayout?.FilePath;
                var checkpoint = area.Checkpoints.FirstOrDefault(x => x.Id == checkpointId);
                if (checkpoint == null)
                {
                    TempData["ErrorMessage"] = "Checkpoint not found.";
                    return RedirectToAction("AreaCheckpoints", new { jobId, areaId });
                }

                ViewBag.JobId = jobId;
                ViewBag.AreaId = areaId;
                ViewBag.AreaName = area.AreaName;
                ViewBag.ApiRoot = (client.BaseAddress?.ToString() ?? "")
                    .Replace("/api/", "/")
                    .Replace("/api", "")
                    .TrimEnd('/');
                ViewBag.CheckpointLabels = areas
    .SelectMany(x => x.Checkpoints ?? new List<IhmCheckpointOptionDto>())
    .Where(x => x.Id > 0)
    .Where(x => x.SurveyJobId == jobId)
    .Where(x => !string.IsNullOrWhiteSpace(x.SampleNo))
    .Where(x => string.Equals(
        (x.CheckResult ?? "").Trim(),
        "YES",
        StringComparison.OrdinalIgnoreCase))
    .ToDictionary(
        x => x.Id,
        x => x.SampleNo!.Trim()
    );
                ViewBag.Layouts = attachments
                    .Where(x =>
                        string.Equals(x.Target, "common", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(x.Target, "machinery", StringComparison.OrdinalIgnoreCase))
                    .ToList();

                return View(checkpoint);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Failed to load checkpoint: " + ex.Message;
                return RedirectToAction("AreaCheckpoints", new { jobId, areaId });
            }
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> SaveCheckpointAudit(SaveCheckpointAuditRequest request)
        {
            try
            {
                var client = CreateApiClient();
                var payload = new
                {
                    sampleNo = request.SampleNo,
                    description = request.Description ?? "",
                    tableType = request.TableType,
                    location = request.Location,
                    equipmentName = request.EquipmentName,
                    component = request.Component,
                    materialCategory = request.MaterialCategory,
                    hazardousMaterial = request.HazardousMaterial,
                    quantityUnitKg = CleanTextValue(request.QuantityUnitKg),
                    quantityNo = CleanTextValue(request.QuantityNo),
                    quantityTotalKg = CleanTextValue(request.QuantityTotalKg),
                    manufacturerBrandName = request.ManufacturerBrandName,
                    documentAnalysisResult = request.DocumentAnalysisResult,
                    samplingCheck = request.SamplingCheck,
                    visualCheck = request.VisualCheck,
                    checkResult = request.CheckResult,
                    auditStatus = ToCheckpointAuditStatusValue(request.AuditStatus ?? request.AuditResult),
                    isPchm = request.IsPchm,
                    remarks = request.Remarks,
                    locationRemarks = request.LocationRemarks,
                    updatedByUserId = HttpContext.Session.GetInt32("UserId") ?? 0
                };

                var response = await client.PutAsync(
                    $"ihm-survey/checkpoints/{request.CheckpointId}/details",
                    new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json"));
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    var errorMessage = body;
                    try
                    {
                        // API errors come back as { "message": "..." }.
                        var parsed = Newtonsoft.Json.Linq.JToken.Parse(body);
                        var apiMessage = parsed.Type == Newtonsoft.Json.Linq.JTokenType.Object
                            ? (string?)(parsed["message"] ?? parsed["Message"])
                            : null;
                        if (!string.IsNullOrWhiteSpace(apiMessage))
                            errorMessage = apiMessage;
                    }
                    catch
                    {
                        // Plain-text error: show as is.
                    }

                    if (Request.Headers.TryGetValue("X-Requested-With", out var requestedWith) &&
                        string.Equals(requestedWith.ToString(), "XMLHttpRequest", StringComparison.OrdinalIgnoreCase))
                    {
                        return StatusCode((int)response.StatusCode, new
                        {
                            message = string.IsNullOrWhiteSpace(errorMessage)
                                ? "Unable to save checkpoint."
                                : errorMessage
                        });
                    }

                    TempData["ErrorMessage"] = string.IsNullOrWhiteSpace(errorMessage)
                        ? "Unable to save checkpoint."
                        : errorMessage;
                    return RedirectToAction("CheckpointDetail", new
                    {
                        jobId = request.JobId,
                        areaId = request.AreaId,
                        checkpointId = request.CheckpointId
                    });
                }

                TempData["SuccessMessage"] = "Checkpoint saved successfully.";

                if (Request.Headers.TryGetValue("X-Requested-With", out var ajaxHeader) &&
                    string.Equals(ajaxHeader.ToString(), "XMLHttpRequest", StringComparison.OrdinalIgnoreCase))
                {
                    return Ok(new { message = "Checkpoint saved successfully." });
                }
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Unable to save checkpoint: " + ex.Message;
            }

            if (request.ReturnToAreaList)
            {
                return RedirectToAction("AreaCheckpoints", new
                {
                    jobId = request.JobId,
                    areaId = request.AreaId
                });
            }

            return RedirectToAction("CheckpointDetail", new
            {
                jobId = request.JobId,
                areaId = request.AreaId,
                checkpointId = request.CheckpointId
            });
        }

        [HttpGet]
        public async Task<IActionResult> GetCheckpointPhotos(int checkpointId)
        {
            try
            {
                var client = CreateApiClient();
                var photos = await GetAsync<List<IhmSamplingPhotoDto>>(
                    client,
                    $"ihm-survey/checkpoints/{checkpointId}/photos"
                ) ?? new List<IhmSamplingPhotoDto>();

                return Json(photos);
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }

        // Downloads a checkpoint image through this site. The images live on
        // the API host, and a browser will not "download" a file from another
        // host (it opens it instead, or blocks the fetch because of CORS). The
        // photo is looked up by id from the API, so only checkpoint photos can
        // be fetched here.
        [HttpGet]
        public async Task<IActionResult> DownloadCheckpointPhoto(int checkpointId, int photoId, string? fileName)
        {
            try
            {
                var client = CreateApiClient();
                var photos = await GetAsync<List<IhmSamplingPhotoDto>>(
                    client,
                    $"ihm-survey/checkpoints/{checkpointId}/photos"
                ) ?? new List<IhmSamplingPhotoDto>();

                var photo = photos.FirstOrDefault(x => x.Id == photoId);
                if (photo == null || string.IsNullOrWhiteSpace(photo.FilePath))
                    return NotFound("Image not found.");

                var apiRoot = (client.BaseAddress?.ToString() ?? "")
                    .Replace("/api/", "/")
                    .Replace("/api", "")
                    .TrimEnd('/');
                var path = photo.FilePath.Trim();
                var imageUrl = path.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                    ? path
                    : $"{apiRoot}/{path.TrimStart('/')}";

                // Only fetch from the API's own host.
                if (!Uri.TryCreate(imageUrl, UriKind.Absolute, out var imageUri) ||
                    client.BaseAddress == null ||
                    !string.Equals(imageUri.Host, client.BaseAddress.Host, StringComparison.OrdinalIgnoreCase))
                {
                    return BadRequest("Invalid image location.");
                }

                using var response = await client.GetAsync(imageUri);
                if (!response.IsSuccessStatusCode)
                    return StatusCode((int)response.StatusCode, "Unable to download the image.");

                var bytes = await response.Content.ReadAsByteArrayAsync();
                var contentType = response.Content.Headers.ContentType?.MediaType ?? "image/jpeg";

                var safeName = string.IsNullOrWhiteSpace(fileName)
                    ? $"checkpoint_{checkpointId}_{photoId}.jpg"
                    : System.Text.RegularExpressions.Regex.Replace(fileName, @"[^A-Za-z0-9_.-]+", "_");
                if (!System.IO.Path.HasExtension(safeName))
                    safeName += ".jpg";

                // File(...) with a name sends Content-Disposition: attachment.
                return File(bytes, contentType, safeName);
            }
            catch (Exception ex)
            {
                return StatusCode(500, "Unable to download the image: " + ex.Message);
            }
        }

        [HttpPost]
        public async Task<IActionResult> UploadCheckpointPhotos(int jobId, int checkpointId, List<IFormFile> files)
        {
            if (files == null || files.Count == 0 || files.All(x => x.Length == 0))
                return BadRequest("Please select one or more images.");

            try
            {
                var client = CreateApiClient();
                var uploaded = new List<IhmSamplingPhotoDto>();

                foreach (var file in files.Where(x => x.Length > 0))
                {
                    var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
                    if (extension is not (".jpg" or ".jpeg" or ".png" or ".webp"))
                        return BadRequest("Only JPG, JPEG, PNG and WEBP images are supported.");

                    using var content = new MultipartFormDataContent();
                    await using var stream = file.OpenReadStream();
                    content.Add(new StreamContent(stream), "file", file.FileName);

                    var response = await client.PostAsync(
                        $"ihm-survey/jobs/{jobId}/checkpoints/{checkpointId}/photos",
                        content);
                    var body = await response.Content.ReadAsStringAsync();

                    if (!response.IsSuccessStatusCode)
                    {
                        Response.StatusCode = (int)response.StatusCode;
                        return Content(body);
                    }

                    var photo = JsonConvert.DeserializeObject<IhmSamplingPhotoDto>(body);
                    if (photo != null)
                        uploaded.Add(photo);
                }

                return Json(uploaded);
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }

        [HttpPost]
        public async Task<IActionResult> DeleteCheckpointPhoto(int photoId)
        {
            try
            {
                var client = CreateApiClient();
                var response = await client.DeleteAsync($"ihm-survey/sampling-photos/{photoId}");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(body);
                }

                return Ok();
            }
            catch (Exception ex)
            {
                Response.StatusCode = 500;
                return Json(new { message = ex.Message });
            }
        }

        [HttpPost]
        public async Task<IActionResult> SaveAppendixThreeSelection(
    int checkpointId,
    [FromBody] AppendixThreeSelectionRequest request)
        {
            var client = CreateApiClient();

            var response = await client.PostAsJsonAsync(
                $"ihm-survey/checkpoints/{checkpointId}/appendix-three-selection",
                request);

            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                Response.StatusCode = (int)response.StatusCode;
                return Content(body);
            }

            return Content(body, "application/json");
        }

        // AI-assisted history: record when "Use" is clicked, undo, and status.
        // The remark text itself is still saved by the normal Save button.
        [HttpPost]
        public async Task<IActionResult> RecordAiSuggestionUse(int checkpointId, [FromBody] System.Text.Json.JsonElement body)
            => await ForwardAiLog(c => c.PostAsync($"ihm-survey/checkpoints/{checkpointId}/ai-suggestion-log",
                new StringContent(body.GetRawText(), System.Text.Encoding.UTF8, "application/json")));

        [HttpPost]
        public async Task<IActionResult> UndoAiSuggestionUse(int id)
            => await ForwardAiLog(c => c.PostAsync($"ihm-survey/ai-suggestion-log/{id}/undo", null));

        [HttpGet]
        public async Task<IActionResult> GetAiSuggestionStatus(int checkpointId)
            => await ForwardAiLog(c => c.GetAsync($"ihm-survey/checkpoints/{checkpointId}/ai-suggestion-log"));

        // Checkpoint recommendation: AI draft (not saved), then approve/save.
        [HttpGet]
        public async Task<IActionResult> GetRecommendation(int checkpointId)
            => await ForwardAiLog(c => c.GetAsync($"ihm-survey/checkpoints/{checkpointId}/recommendation"));

        [HttpPost]
        public async Task<IActionResult> SuggestRecommendation(int checkpointId, [FromBody] System.Text.Json.JsonElement body)
            => await ForwardAiLog(c => c.PostAsync($"ihm-survey/checkpoints/{checkpointId}/recommendation/suggest",
                new StringContent(body.GetRawText(), System.Text.Encoding.UTF8, "application/json")), TimeSpan.FromSeconds(120));

        [HttpPost]
        public async Task<IActionResult> SaveRecommendation(int checkpointId, [FromBody] System.Text.Json.JsonElement body)
            => await ForwardAiLog(c => c.PutAsync($"ihm-survey/checkpoints/{checkpointId}/recommendation",
                new StringContent(body.GetRawText(), System.Text.Encoding.UTF8, "application/json")));

        [HttpPost]
        public async Task<IActionResult> DeleteRecommendation(int checkpointId)
            => await ForwardAiLog(c => c.DeleteAsync($"ihm-survey/checkpoints/{checkpointId}/recommendation"));

        private async Task<IActionResult> ForwardAiLog(Func<HttpClient, Task<HttpResponseMessage>> send, TimeSpan? timeout = null)
        {
            try
            {
                var client = CreateApiClient();
                if (timeout.HasValue) client.Timeout = timeout.Value;
                var response = await send(client);
                var text = await response.Content.ReadAsStringAsync();
                Response.StatusCode = (int)response.StatusCode;
                return Content(text, response.IsSuccessStatusCode ? "application/json" : "text/plain");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                return Content("Could not reach the server.");
            }
        }

        // AI suggestion for Remarks / Location Remarks (backend + Ollama).
        // Read-only: nothing is saved until the user presses Save.
        [HttpPost]
        public async Task<IActionResult> SuggestRemarks([FromBody] RemarkSuggestionRequest request)
        {
            var client = CreateApiClient();
            client.Timeout = TimeSpan.FromSeconds(120);

            try
            {
                var response = await client.PostAsJsonAsync("ihm-survey/ai/remark-suggestion", request);
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(string.IsNullOrWhiteSpace(body)
                        ? "AI suggestions are not available right now."
                        : body);
                }

                return Content(body, "application/json");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                return Content("AI suggestions are not available right now. Please try again.");
            }
        }

        // Translation of Remarks / Location Remarks to English (backend + Gemini).
        [HttpPost]
        public async Task<IActionResult> TranslateRemarks([FromBody] RemarkSuggestionRequest request)
        {
            var client = CreateApiClient();
            client.Timeout = TimeSpan.FromSeconds(60);
            try
            {
                var response = await client.PostAsJsonAsync("ihm-survey/ai/remark-translate",
                    new { request.Remarks, request.LocationRemarks });
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    Response.StatusCode = (int)response.StatusCode;
                    return Content(string.IsNullOrWhiteSpace(body) ? "Translation is not available right now." : body);
                }
                return Content(body, "application/json");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                return Content("Translation is not available right now. Please try again.");
            }
        }

        public class RemarkSuggestionRequest
        {
            public string? Remarks { get; set; }
            public string? LocationRemarks { get; set; }
            public string? EquipmentName { get; set; }
            public string? Component { get; set; }
            public string? Location { get; set; }
            public string? HazardousMaterial { get; set; }
        }

        public class AppendixThreeSelectionRequest
        {
            public List<int> PhotoIds { get; set; } = new();
        }
        [HttpPost]
        public async Task<IActionResult> RotateAppendixThreeImage(int photoId)
        {
            var client = CreateApiClient();

            var response = await client.PostAsync(
                $"ihm-survey/sampling-photos/{photoId}/appendix-three-rotate",
                null);

            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                Response.StatusCode = (int)response.StatusCode;
                return Content(body);
            }

            return Content(body, "application/json");
        }
        [HttpPost]
        public async Task<IActionResult> SaveAppendixThreeEditedImage(
    int photoId,
    IFormFile file,
    [FromForm] int width,
    [FromForm] int height)
        {
            if (file == null || file.Length == 0)
                return BadRequest("Edited image is required.");

            var client = CreateApiClient();

            using var content = new MultipartFormDataContent();
            await using var stream = file.OpenReadStream();

            content.Add(new StreamContent(stream), "file", file.FileName);
            content.Add(new StringContent(width.ToString()), "width");
            content.Add(new StringContent(height.ToString()), "height");

            var response = await client.PostAsync(
                $"ihm-survey/sampling-photos/{photoId}/appendix-three-edit",
                content);

            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                Response.StatusCode = (int)response.StatusCode;
                return Content(body);
            }

            return Content(body, "application/json");
        }
        public async Task<IActionResult> ProjectInfo(int jobId, string? ihmCompletionFilter = null, string? returnUrl = null)
        {
            try
            {
                var client = CreateApiClient();
                var response = await client.GetAsync($"survey/jobs/{jobId}");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    TempData["ErrorMessage"] = "Failed to load project information: " + body;
                    return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
                }

                var job = JsonConvert.DeserializeObject<SurveyJobDto>(body);
                if (job == null)
                {
                    TempData["ErrorMessage"] = "Project information not found.";
                    return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
                }

                ViewBag.IhmCompletionFilter = ihmCompletionFilter;
                ViewBag.ReturnUrl = SafeIhmJobReturnUrl(returnUrl, jobId, ihmCompletionFilter);
                return View(job);
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Failed to load project information: " + ex.Message;
                return RedirectToAction("Work", new { jobId, surveyType = "IHM Survey", ihmCompletionFilter });
            }
        }

        [HttpPost]
        public async Task<IActionResult> Create(SurveyJobCreateRequest request, string? ihmCompletionFilter = null)
        {
            var returnAction = request.SurveyType == "IHM Survey" ? "Ihm" : "Ex";

            if (string.IsNullOrWhiteSpace(request.JobNumber) ||
                !request.VesselId.HasValue ||
                string.IsNullOrWhiteSpace(request.AuditPort) ||
                string.IsNullOrWhiteSpace(request.StartDate) ||
                string.IsNullOrWhiteSpace(request.EndDate))
            {
                TempData["ErrorMessage"] = "Job number, vessel, audit port and dates are required.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            if (request.PrimarySurveyorUserId.HasValue &&
                request.SecondarySurveyorUserId.HasValue &&
                request.PrimarySurveyorUserId.Value == request.SecondarySurveyorUserId.Value)
            {
                TempData["ErrorMessage"] = "Primary and secondary surveyor cannot be the same user.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            var client = CreateApiClient();

            var payload = new
            {
                moduleType = request.SurveyType == "IHM Survey" ? 2 : 1,
                projectId = request.ProjectId,
                jobNumber = request.JobNumber.Trim(),
                clientName = request.ClientName?.Trim(),
                projectName = request.ProjectName?.Trim(),
                vesselId = request.VesselId,
                siteName = request.AuditPort?.Trim(),
                auditPort = request.AuditPort?.Trim(),
                auditAddress = request.AuditAddress?.Trim(),
                startDate = request.StartDate,
                endDate = request.EndDate,
                assignedManagerId = request.SurveyType == "IHM Survey" ? request.AssignedManagerId : null,
                createdByUserId = HttpContext.Session.GetInt32("UserId") ?? 0
            };

            var response = await client.PostAsync(
                "survey/jobs",
                new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json")
            );

            var body = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
            {
                TempData["ErrorMessage"] = "Create job failed: " + body;
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            var createdJob = JsonConvert.DeserializeObject<SurveyJobDto>(body);

            if (createdJob != null)
            {
                await AssignSurveyorsInternal(client, createdJob.Id, request.PrimarySurveyorUserId, request.SecondarySurveyorUserId);
            }

            TempData["SuccessMessage"] = "Survey job created successfully.";
            return RedirectToAction(returnAction, new { ihmCompletionFilter });
        }

        [HttpPost]
        public async Task<IActionResult> AssignSurveyors(
            int jobId,
            int? assignedManagerId,
            int? primarySurveyorUserId,
            int? secondarySurveyorUserId,
            string surveyType,
            string? ihmCompletionFilter = null)
        {
            var returnAction = surveyType == "IHM Survey" ? "Ihm" : "Ex";

            if (primarySurveyorUserId.HasValue &&
                secondarySurveyorUserId.HasValue &&
                primarySurveyorUserId.Value == secondarySurveyorUserId.Value)
            {
                TempData["ErrorMessage"] = "Primary and secondary surveyor cannot be the same user.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            try
            {
                var client = CreateApiClient();
                if (surveyType == "IHM Survey")
                {
                    await UpdateAssignedManagerInternal(client, jobId, assignedManagerId);
                }
                await AssignSurveyorsInternal(client, jobId, primarySurveyorUserId, secondarySurveyorUserId);
                TempData["SuccessMessage"] = "Survey assignment updated successfully.";
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Assign surveyors failed: " + ex.Message;
            }

            return RedirectToAction(returnAction, new { ihmCompletionFilter });
        }

        [HttpPost]
        public async Task<IActionResult> Edit(int jobId, SurveyJobCreateRequest request, string? ihmCompletionFilter = null)
        {
            var returnAction = request.SurveyType == "IHM Survey" ? "Ihm" : "Ex";

            if (jobId <= 0 ||
                !request.VesselId.HasValue ||
                string.IsNullOrWhiteSpace(request.AuditPort) ||
                string.IsNullOrWhiteSpace(request.StartDate) ||
                string.IsNullOrWhiteSpace(request.EndDate))
            {
                TempData["ErrorMessage"] = "Vessel, audit port and dates are required.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            if (request.PrimarySurveyorUserId.HasValue &&
                request.SecondarySurveyorUserId.HasValue &&
                request.PrimarySurveyorUserId.Value == request.SecondarySurveyorUserId.Value)
            {
                TempData["ErrorMessage"] = "Primary and secondary surveyor cannot be the same user.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            try
            {
                var client = CreateApiClient();
                var payload = new
                {
                    clientName = request.ClientName?.Trim(),
                    projectName = request.ProjectName?.Trim(),
                    vesselId = request.VesselId,
                    siteName = request.AuditPort?.Trim(),
                    auditPort = request.AuditPort?.Trim(),
                    auditAddress = request.AuditAddress?.Trim(),
                    startDate = request.StartDate,
                    surveyDate = request.SurveyDate,
                    endDate = request.EndDate,
                    assignedManagerId = request.SurveyType == "IHM Survey" ? request.AssignedManagerId : null
                };

                var response = await client.PutAsync(
                    $"survey/jobs/{jobId}",
                    new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json")
                );
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    TempData["ErrorMessage"] = "Edit job failed: " + ExtractApiErrorMessage(body);
                    return RedirectToAction(returnAction, new { ihmCompletionFilter });
                }

                if (request.SurveyType == "IHM Survey")
                {
                    await UpdateAssignedManagerInternal(client, jobId, request.AssignedManagerId);
                }
                await AssignSurveyorsInternal(client, jobId, request.PrimarySurveyorUserId, request.SecondarySurveyorUserId);

                TempData["SuccessMessage"] = "Survey job updated successfully.";
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Edit job failed: " + ex.Message;
            }

            return RedirectToAction(returnAction, new { ihmCompletionFilter });
        }

        [HttpPost]
        public async Task<IActionResult> UpdateSurveyDate(int jobId, string surveyDate, string surveyType, string? ihmCompletionFilter = null)
        {
            var returnAction = surveyType == "IHM Survey" ? "Ihm" : "Ex";

            if (string.IsNullOrWhiteSpace(surveyDate))
            {
                TempData["ErrorMessage"] = "Survey date is required.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }

            try
            {
                var client = CreateApiClient();
                var payload = new { surveyDate };
                var response = await client.PostAsync(
                    $"survey/jobs/{jobId}/survey-date",
                    new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json")
                );
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    TempData["ErrorMessage"] = "Survey date update failed: " + body;
                    return RedirectToAction(returnAction, new { ihmCompletionFilter });
                }

                TempData["SuccessMessage"] = "Survey date saved successfully.";
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Survey date update failed: " + ex.Message;
            }

            return RedirectToAction(returnAction, new { ihmCompletionFilter });
        }

        [HttpPost]
        public async Task<IActionResult> Delete(int jobId, string surveyType, string? ihmCompletionFilter = null)
        {
            var returnAction = surveyType == "IHM Survey" ? "Ihm" : "Ex";

            try
            {
                var client = CreateApiClient();
                var response = await client.DeleteAsync($"survey/jobs/{jobId}");
                var body = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    TempData["ErrorMessage"] = "Delete failed: " + ExtractApiErrorMessage(body);
                    return RedirectToAction(returnAction, new { ihmCompletionFilter });
                }

                TempData["SuccessMessage"] = "Survey job deleted successfully.";
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Delete failed: " + ex.Message;
                return RedirectToAction(returnAction, new { ihmCompletionFilter });
            }
        }

        [HttpGet]
        public async Task<IActionResult> IhmLayoutOptions(int jobId)
        {
            if (jobId <= 0)
                return BadRequest(new { message = "Invalid survey job selected." });

            try
            {
                var client = CreateApiClient();
                var response = await client.GetAsync($"ihm-survey/jobs/{jobId}/layout-options");
                var responseBody = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning(
                        "IHM layout options load failed for job {JobId}. Status: {Status}. Body: {Body}",
                        jobId,
                        (int)response.StatusCode,
                        responseBody);
                    return StatusCode(
                        (int)response.StatusCode,
                        new { message = ExtractApiErrorMessage(responseBody) });
                }

                return Content(responseBody, "application/json");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to load IHM layout options for job {JobId}", jobId);
                return StatusCode(500, new { message = ex.Message });
            }
        }

        [HttpPost]
        public async Task<IActionResult> UploadIhmExcel(int jobId, IFormFile file, string? ihmCompletionFilter = null)
        {
            try
            {
                if (file == null || file.Length == 0)
                {
                    TempData["ErrorMessage"] = "Please select an Excel file.";
                    return RedirectToAction("Ihm", new { ihmCompletionFilter });
                }

                var client = CreateApiClient();

                var existingAreas = await GetAsync<List<IhmAreaOptionDto>>(
                    client,
                    $"ihm-survey/jobs/{jobId}/areas-with-checkpoints");

                var isReupload = existingAreas != null && existingAreas.Any();

                var message = await UploadFile(jobId, file, $"ihm-survey/jobs/{jobId}/import-excel", "file");

                TempData["SuccessMessage"] = isReupload
                    ? "VSCP Checklist Template replaced successfully."
                    : "VSCP Checklist Template uploaded successfully.";
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }
            catch (Exception ex)
            {
                TempData["ErrorMessage"] = "Excel upload failed: " + ex.Message;
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }
        }

        [HttpGet]
        public async Task<IActionResult> ViewVscpChecklist(int jobId, string? ihmCompletionFilter = null)
        {
            var response = await CreateApiClient()
                .GetAsync($"ihm-survey/jobs/{jobId}/vscp-checklist");

            if (!response.IsSuccessStatusCode)
            {
                TempData["ErrorMessage"] = await response.Content.ReadAsStringAsync();
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }

            var contentType = response.Content.Headers.ContentType?.ToString()
                ?? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            var fileName = response.Content.Headers.ContentDisposition?.FileNameStar
                ?? response.Content.Headers.ContentDisposition?.FileName?.Trim('"')
                ?? $"vscp-checklist-{jobId}.xlsx";

            return File(await response.Content.ReadAsByteArrayAsync(), contentType, fileName);
        }



        [HttpPost]
        public async Task<IActionResult> UploadIhmLayout(int jobId, IFormFile file, string? ihmCompletionFilter = null)
        {
            if (file == null || file.Length == 0)
            {
                TempData["ErrorMessage"] = "Please select a layout file.";
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }

            var client = CreateApiClient();
            var uploadedByUserId = HttpContext.Session.GetInt32("UserId") ?? 0;

            using var content = new MultipartFormDataContent();
            content.Add(new StringContent("IhmLayout"), "relatedModule");
            content.Add(new StringContent(uploadedByUserId.ToString()), "uploadedByUserId");

            await using var stream = file.OpenReadStream();
            content.Add(new StreamContent(stream), "file", file.FileName);

            var response = await client.PostAsync($"survey/jobs/{jobId}/photos", content);
            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                TempData["ErrorMessage"] = "Failed to upload layout: " + body;
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }

            TempData["SuccessMessage"] = "Layout uploaded successfully.";
            return RedirectToAction("Ihm", new { ihmCompletionFilter });
        }

        [HttpPost]
        public async Task<IActionResult> UploadIhmAreaLayout(
    int jobId,
    List<string> layoutTargets,
    List<string> newAreaNames,
    List<string> assignedAreaIds,
    List<string>? replaceLayoutIds,
    List<IFormFile> files,
    string? ihmCompletionFilter = null)
        {
            var isAjax = Request.Headers["X-Requested-With"] == "XMLHttpRequest"
                || Request.Headers.Accept.Any(x => x.Contains("application/json", StringComparison.OrdinalIgnoreCase));
            var uploadedCount = 0;

            if (files == null || files.Count == 0 || files.All(x => x.Length == 0))
            {
                if (isAjax) return BadRequest(new { message = "Please add at least one layout file." });
                TempData["ErrorMessage"] = "Please add at least one layout file.";
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }

            if (layoutTargets == null || layoutTargets.Count != files.Count)
            {
                if (isAjax) return BadRequest(new { message = "Layout upload list is invalid. Please add the files again." });
                TempData["ErrorMessage"] = "Layout upload list is invalid. Please add the files again.";
                return RedirectToAction("Ihm", new { ihmCompletionFilter });
            }

            try
            {
                var client = CreateApiClient();

                for (var i = 0; i < files.Count; i++)
                {
                    var file = files[i];
                    if (file == null || file.Length == 0)
                        continue;

                    var layoutTarget = layoutTargets[i];
                    var normalizedTarget = (layoutTarget ?? "")
                        .Trim()
                        .ToLowerInvariant();

                    if (normalizedTarget != "common" && normalizedTarget != "machinery")
                        throw new InvalidOperationException($"Select GA Layout or Machinery Layout for {file.FileName}.");

                    var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
                    if (extension is not (".jpg" or ".jpeg" or ".png" or ".webp" or ".pdf"))
                        throw new InvalidOperationException("Only JPG, PNG, WEBP images and PDF files are supported.");

                    using var content = new MultipartFormDataContent();
                    content.Add(new StringContent((HttpContext.Session.GetInt32("UserId") ?? 0).ToString()), "uploadedByUserId");
                    if (normalizedTarget == "machinery" && assignedAreaIds != null && i < assignedAreaIds.Count)
                        content.Add(new StringContent(assignedAreaIds[i] ?? ""), "assignedAreaIds");
                    if (normalizedTarget == "machinery" && replaceLayoutIds != null && i < replaceLayoutIds.Count && !string.IsNullOrWhiteSpace(replaceLayoutIds[i]))
                        content.Add(new StringContent(replaceLayoutIds[i]), "replaceLayoutId");

                    await using var stream = file.OpenReadStream();
                    content.Add(new StreamContent(stream), "file", file.FileName);

                    var endpoint = normalizedTarget == "machinery"
                        ? $"ihm-survey/jobs/{jobId}/machinery-layout"
                        : $"ihm-survey/jobs/{jobId}/ga-layout";

                    var uploadResponse = await client.PostAsync(endpoint, content);
                    if (!uploadResponse.IsSuccessStatusCode)
                    {
                        var errorBody = await uploadResponse.Content.ReadAsStringAsync();
                        throw new InvalidOperationException(
                            string.IsNullOrWhiteSpace(errorBody)
                                ? $"Upload failed for {file.FileName}. API returned {(int)uploadResponse.StatusCode} {uploadResponse.ReasonPhrase}."
                                : ExtractApiErrorMessage(errorBody));
                    }

                    uploadedCount++;
                }

                // AJAX uploads show their own toast; a TempData message would
                // otherwise pop up again on the next page load.
                if (!isAjax)
                    TempData["SuccessMessage"] = $"{uploadedCount} layout file(s) uploaded successfully.";
            }
            catch (Exception ex)
            {
                if (isAjax) return BadRequest(new { message = "Failed to upload layouts: " + ex.Message });
                TempData["ErrorMessage"] = "Failed to upload layouts: " + ex.Message;
            }

            if (isAjax)
                return Json(new { success = true, uploadedCount });

            return RedirectToAction("Ihm", new { ihmCompletionFilter });
        }
        [HttpPost]
        public async Task<IActionResult> DeleteIhmLayoutAttachment(int jobId, string target)
        {
            if (jobId <= 0 || string.IsNullOrWhiteSpace(target))
                return BadRequest("Invalid layout delete request.");

            var client = CreateApiClient();

            var response = await client.DeleteAsync(
                $"ihm-survey/jobs/{jobId}/layouts?target={Uri.EscapeDataString(target)}");

            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
                return StatusCode(
                    (int)response.StatusCode,
                    string.IsNullOrWhiteSpace(body) ? "Failed to delete layout attachment." : body);

            return Content(body, "application/json");
        }
        [HttpPost]
        public async Task<IActionResult> UpdateMachineryAssignment(int jobId, int layoutId, string assignedAreaIds)
        {
            var client = CreateApiClient();
            using var content = new MultipartFormDataContent();
            content.Add(new StringContent(assignedAreaIds ?? ""), "assignedAreaIds");
            var response = await client.PutAsync($"ihm-survey/jobs/{jobId}/machinery-layouts/{layoutId}/assignment", content);
            var body = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
                return StatusCode((int)response.StatusCode,
                    string.IsNullOrWhiteSpace(body) ? "Failed to update Machinery area assignment." : body);
            return Content(body, "application/json");
        }

        [HttpPost]
        public async Task<IActionResult> DeleteMachineryFile(int jobId, int layoutId)
        {
            var client = CreateApiClient();
            var response = await client.DeleteAsync($"ihm-survey/jobs/{jobId}/machinery-layouts/{layoutId}");
            var body = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
                return StatusCode((int)response.StatusCode,
                    string.IsNullOrWhiteSpace(body) ? "Failed to delete Machinery file." : body);
            return Content(body, "application/json");
        }

        private async Task AssignSurveyorsInternal(HttpClient client, int jobId, int? primaryId, int? secondaryId)
        {
            var payload = new
            {
                primarySurveyorUserId = primaryId,
                secondarySurveyorUserId = secondaryId,
                assignedByUserId = HttpContext.Session.GetInt32("UserId") ?? 0
            };

            var response = await client.PostAsync(
                $"survey/jobs/{jobId}/assign-surveyors",
                new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json")
            );

            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync();
                throw new InvalidOperationException(
                    string.IsNullOrWhiteSpace(body)
                        ? "Unable to assign surveyors."
                        : body);
            }
        }

        private async Task UpdateAssignedManagerInternal(HttpClient client, int jobId, int? assignedManagerId)
        {
            var payload = new
            {
                assignedManagerId
            };

            var response = await client.PostAsync(
                $"survey/jobs/{jobId}/assigned-manager",
                new StringContent(JsonConvert.SerializeObject(payload), Encoding.UTF8, "application/json")
            );

            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync();
                throw new InvalidOperationException(
                    string.IsNullOrWhiteSpace(body)
                        ? "Unable to update assigned manager."
                        : body);
            }
        }

        private async Task<string> UploadFile(int jobId, IFormFile file, string url, string fieldName)
        {
            if (file == null || file.Length == 0)
                throw new InvalidOperationException("Please select a file.");

            var client = CreateApiClient();
            using var content = new MultipartFormDataContent();
            using var stream = file.OpenReadStream();
            content.Add(new StreamContent(stream), fieldName, file.FileName);

            var response = await client.PostAsync(url, content);
            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                var message = ExtractUploadErrorMessage(body);
                throw new InvalidOperationException(
                    string.IsNullOrWhiteSpace(message)
                        ? "Upload failed. Please check the Excel format."
                        : message);
            }

            return body;
        }

        private static string ExtractUploadErrorMessage(string body)
        {
            if (string.IsNullOrWhiteSpace(body))
                return string.Empty;

            try
            {
                var token = Newtonsoft.Json.Linq.JToken.Parse(body);
                var message = token["message"]?.ToString()
                    ?? token["Message"]?.ToString();
                var inner = token["innerException"]?.ToString()
                    ?? token["InnerException"]?.ToString();

                if (!string.IsNullOrWhiteSpace(inner) &&
                    !string.Equals(message, inner, StringComparison.OrdinalIgnoreCase))
                    return $"{message} {inner}".Trim();

                if (!string.IsNullOrWhiteSpace(message))
                    return message;
            }
            catch
            {
            }

            return body;
        }

        private static string ExtractApiErrorMessage(string body)
        {
            if (string.IsNullOrWhiteSpace(body))
                return "No error details returned by API.";

            try
            {
                var token = Newtonsoft.Json.Linq.JToken.Parse(body);
                var message = token["message"]?.ToString()
                    ?? token["Message"]?.ToString()
                    ?? token["title"]?.ToString()
                    ?? token["Title"]?.ToString();

                if (!string.IsNullOrWhiteSpace(message))
                    return message;
            }
            catch
            {
                // The API may return plain text.
            }

            return body;
        }

        private HttpClient CreateApiClient()
        {
            var client = _clientFactory.CreateClient("ApiClient");
            var jwt = HttpContext.Session.GetString("JWT");

            if (!string.IsNullOrWhiteSpace(jwt))
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", jwt);

            return client;
        }

        private string SafeIhmJobReturnUrl(string? returnUrl, int jobId, string? ihmCompletionFilter)
        {
            if (!string.IsNullOrWhiteSpace(returnUrl) && Url.IsLocalUrl(returnUrl))
                return returnUrl;

            return BuildIhmJobReturnUrl(jobId, ihmCompletionFilter);
        }

        private string SafeSurveyAreasReturnUrl(string? returnUrl, int jobId, string? ihmCompletionFilter)
        {
            if (!string.IsNullOrWhiteSpace(returnUrl) && Url.IsLocalUrl(returnUrl))
                return returnUrl;

            var filter = string.IsNullOrWhiteSpace(ihmCompletionFilter)
                ? ""
                : $"&ihmCompletionFilter={Uri.EscapeDataString(ihmCompletionFilter)}";
            return $"/SurveyJobs/SurveyAreas?jobId={jobId}{filter}";
        }

        private static string BuildIhmJobReturnUrl(int jobId, string? ihmCompletionFilter)
        {
            var filter = string.IsNullOrWhiteSpace(ihmCompletionFilter)
                ? ""
                : $"&ihmCompletionFilter={Uri.EscapeDataString(ihmCompletionFilter)}";
            return $"/SurveyJobs/Work?jobId={jobId}&surveyType=IHM%20Survey{filter}";
        }


        private static async Task<T?> GetAsync<T>(HttpClient client, string url)
        {
            var response = await client.GetAsync(url);
            response.EnsureSuccessStatusCode();

            var json = await response.Content.ReadAsStringAsync();
            return JsonConvert.DeserializeObject<T>(json);
        }
        private static string? CleanTextValue(string? value)
        {
            if (string.IsNullOrWhiteSpace(value) || value.Trim() == "-")
                return null;

            return value.Trim();
        }
        private static decimal? ToNullableDecimal(string? value)
        {
            if (string.IsNullOrWhiteSpace(value) || value.Trim() == "-")
                return null;

            return decimal.TryParse(value, out var result) ? result : null;
        }
        private static int ToCheckpointAuditStatusValue(string? status)
        {
            return (status ?? "").Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "") switch
            {
                "inprogress" or "2" => 2,
                "done" or "3" => 3,
                _ => 1
            };
        }
    }
    public class AutoMapLayoutMarkersRequest
    {
        public int JobId { get; set; }
        public int AreaId { get; set; }
        public string ImagePath { get; set; } = string.Empty;
    }
    public class SurveyJobCreateRequest
    {
        public string SurveyType { get; set; } = "IHM Survey";
        public int? ProjectId { get; set; }
        public string JobNumber { get; set; } = "";
        public string? ClientName { get; set; }
        public string? ProjectName { get; set; }
        public int? VesselId { get; set; }
        public string? AuditPort { get; set; }
        public string? AuditAddress { get; set; }
        public string? StartDate { get; set; }
        public string? SurveyDate { get; set; }
        public string? EndDate { get; set; }
        public int? AssignedManagerId { get; set; }
        public int? PrimarySurveyorUserId { get; set; }
        public int? SecondarySurveyorUserId { get; set; }
    }

    public class SaveCheckpointAuditRequest
    {
        public int JobId { get; set; }
        public int AreaId { get; set; }
        public int CheckpointId { get; set; }
        public string? SampleNo { get; set; }
        public string? Description { get; set; }
        public string? TableType { get; set; }
        public string? Location { get; set; }
        public string? EquipmentName { get; set; }
        public string? Component { get; set; }
        public string? MaterialCategory { get; set; }
        public string? HazardousMaterial { get; set; }
        public string? QuantityUnitKg { get; set; }
        public string? QuantityNo { get; set; }
        public string? QuantityTotalKg { get; set; }
        public string? ManufacturerBrandName { get; set; }
        public string? DocumentAnalysisResult { get; set; }
        public string? SamplingCheck { get; set; }
        public string? VisualCheck { get; set; }
        public string? CheckResult { get; set; }
        public string? AuditResult { get; set; }
        public string? AuditStatus { get; set; }
        public bool IsPchm { get; set; }
        public string? Remarks { get; set; }
        public string? LocationRemarks { get; set; }
        public bool ReturnToAreaList { get; set; }
    }
}
