// Vanguard importer upload over the public VG host (see upload.h).
#include "upload.h"

#include <windows.h>
#include <wininet.h>

#include <cstdio>
#include <mutex>
#include <thread>

#include "client.h"
#include "diagnostics.h"

namespace QuarmCharExporter {
namespace {

// Public VG host (allaclone-nginx via the site's HTTPS front door), so the
// exporter works from anywhere, not just the LAN. Change here if it moves.
constexpr const char *kImporterHost = "vg.southerncodeworks.com";
constexpr INTERNET_PORT kImporterPort = 443;
constexpr const char *kImporterPath = "/upload";
constexpr const char *kBoundary = "----QuarmCharExporterBoundary7MA4YWxkTrZu0gW";

struct UploadState {
  bool active = false;
  bool finished = false;
  std::string message;
};
std::mutex g_upload_mutex;
UploadState g_upload;

void FinishUpload(bool success, std::string message) {
  std::lock_guard<std::mutex> lock(g_upload_mutex);
  g_upload.finished = true;
  g_upload.message = std::move(message);
  (void)success;  // message text already encodes the outcome
}

std::string ReadAll(HINTERNET request) {
  std::string body;
  char buf[4096];
  DWORD read = 0;
  while (InternetReadFile(request, buf, sizeof(buf), &read) && read > 0) body.append(buf, read);
  return body;
}

// Pulls the importer's rejection reasons out of the redirected form page:
// the blade renders "The submission could not be accepted." followed by one
// <li> per blocking issue (name already exists in Vanguard, migration record
// already exists, account not found/revoked/suspended, level cap, ...).
// Returns "" when no error block is present.
std::string ExtractImporterErrors(const std::string &html) {
  const size_t marker = html.find("The submission could not be accepted.");
  if (marker == std::string::npos) return "";
  // Only the <ul> right after the marker is the error list; later <li>s on
  // the page (info bullets) must not be relayed as errors.
  const size_t list_end = html.find("</ul>", marker);
  std::string joined;
  size_t pos = marker;
  for (int count = 0; count < 4; ++count) {
    const size_t li = html.find("<li>", pos);
    const size_t li_end = (li == std::string::npos) ? std::string::npos : html.find("</li>", li);
    if (li == std::string::npos || li_end == std::string::npos ||
        (list_end != std::string::npos && li_end > list_end))
      break;
    std::string text = html.substr(li + 4, li_end - li - 4);
    // Strip any inner tags, then decode the few entities Laravel emits.
    std::string clean;
    bool in_tag = false;
    for (char ch : text) {
      if (ch == '<') in_tag = true;
      if (!in_tag) clean += ch;
      if (ch == '>') in_tag = false;
    }
    auto replace_all = [&clean](const char *from, const char *to) {
      const std::string needle(from);
      size_t at = 0;
      while ((at = clean.find(needle, at)) != std::string::npos) {
        clean.replace(at, needle.size(), to);
        at += std::string(to).size();
      }
    };
    replace_all("&amp;", "&");
    replace_all("&quot;", "\"");
    replace_all("&#039;", "'");
    replace_all("&lt;", "<");
    replace_all("&gt;", ">");
    if (!joined.empty()) joined += " ";
    joined += clean;
    pos = li_end + 5;
  }
  return joined;
}

std::string ExtractCsrfToken(const std::string &html) {
  const size_t name_pos = html.find("_token");
  if (name_pos == std::string::npos) return "";
  const size_t value_pos = html.find("value=", name_pos);
  if (value_pos == std::string::npos) return "";
  const size_t quote = html.find('"', value_pos);
  if (quote == std::string::npos) return "";
  const size_t end = html.find('"', quote + 1);
  if (end == std::string::npos) return "";
  return html.substr(quote + 1, end - quote - 1);
}

void AppendPart(std::string *body, const char *name, const char *filename, const std::string *value) {
  *body += "--";
  *body += kBoundary;
  *body += "\r\nContent-Disposition: form-data; name=\"";
  *body += name;
  *body += '"';
  if (filename) {
    *body += "; filename=\"";
    *body += filename;
    *body += "\"\r\nContent-Type: text/plain";
  }
  *body += "\r\n\r\n";
  if (value) *body += *value;
  *body += "\r\n";
}

void DoUpload(std::string account_name, std::string character_text, std::string spellbook_text,
              std::string popflags_text, std::string keys_text, std::string character_filename,
              std::string spellbook_filename, std::string popflags_filename, std::string keys_filename) {
  Diag::SetStage("UploadThread.InternetOpen");
  HINTERNET session = InternetOpenA("QuarmChar-Exporter/1.0", INTERNET_OPEN_TYPE_DIRECT, nullptr, nullptr, 0);
  if (!session) {
    FinishUpload(false, "QuarmChar-Exporter: upload FAILED (could not open network session).");
    return;
  }
  DWORD timeout_ms = 15000;
  InternetSetOptionA(session, INTERNET_OPTION_CONNECT_TIMEOUT, &timeout_ms, sizeof(timeout_ms));
  InternetSetOptionA(session, INTERNET_OPTION_SEND_TIMEOUT, &timeout_ms, sizeof(timeout_ms));
  InternetSetOptionA(session, INTERNET_OPTION_RECEIVE_TIMEOUT, &timeout_ms, sizeof(timeout_ms));

  std::string result;
  Diag::SetStage("UploadThread.Connect");
  HINTERNET connect = InternetConnectA(session, kImporterHost, kImporterPort, nullptr, nullptr,
                                       INTERNET_SERVICE_HTTP, 0, 0);
  if (!connect) {
    result = "QuarmChar-Exporter: upload FAILED (could not connect to importer at " + std::string(kImporterHost) + ").";
  } else {
    // 1) GET the form to obtain the CSRF token (+ session cookie).
    Diag::SetStage("UploadThread.GetForm");
    std::string token;
    HINTERNET get_req = HttpOpenRequestA(connect, "GET", kImporterPath, "HTTP/1.1", nullptr, nullptr,
                                         INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_RELOAD | INTERNET_FLAG_SECURE, 0);
    if (get_req) {
      if (HttpSendRequestA(get_req, nullptr, 0, nullptr, 0)) token = ExtractCsrfToken(ReadAll(get_req));
      InternetCloseHandle(get_req);
    }

    if (token.empty()) {
      result = "QuarmChar-Exporter: upload FAILED (importer form did not return a CSRF token).";
    } else {
      // 2) POST the multipart submission.
      Diag::SetStage("UploadThread.PostBuild");
      std::string body;
      AppendPart(&body, "_token", nullptr, &token);
      AppendPart(&body, "account_name", nullptr, &account_name);
      AppendPart(&body, "character_export", character_filename.c_str(), &character_text);
      AppendPart(&body, "spellbook_export", spellbook_filename.c_str(), &spellbook_text);
      if (!popflags_text.empty())
        AppendPart(&body, "popflags_export", popflags_filename.c_str(), &popflags_text);
      if (!keys_text.empty()) AppendPart(&body, "keys_export", keys_filename.c_str(), &keys_text);
      body += "--";
      body += kBoundary;
      body += "--\r\n";

      std::string headers = "Content-Type: multipart/form-data; boundary=";
      headers += kBoundary;

      Diag::SetStage("UploadThread.PostSend");
      HINTERNET post_req = HttpOpenRequestA(connect, "POST", kImporterPath, "HTTP/1.1", nullptr, nullptr,
                                            INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_RELOAD | INTERNET_FLAG_SECURE, 0);
      if (!post_req) {
        result = "QuarmChar-Exporter: upload FAILED (could not open importer request).";
      } else if (!HttpSendRequestA(post_req, headers.c_str(), static_cast<DWORD>(headers.size()),
                                   const_cast<char *>(body.data()), static_cast<DWORD>(body.size()))) {
        char buf[128];
        std::snprintf(buf, sizeof(buf), "%lu", GetLastError());
        result = std::string("QuarmChar-Exporter: upload FAILED (send error ") + buf + ").";
      } else {
        Diag::SetStage("UploadThread.ReadResponse");
        std::string response = ReadAll(post_req);
        if (response.find("awaiting GM review") != std::string::npos ||
            response.find("submitted successfully") != std::string::npos) {
          result = "QuarmChar-Exporter: uploaded to Vanguard importer for account '" + account_name +
                   "' (awaiting GM review).";
        } else if (const std::string errors = ExtractImporterErrors(response); !errors.empty()) {
          // e.g. "Character name is already present in Vanguard, ..."
          result = "QuarmChar-Exporter: importer rejected the upload: " + errors;
        } else {
          char status_buf[64] = "";
          DWORD status = 0;
          DWORD status_size = sizeof(status_buf);
          if (HttpQueryInfoA(post_req, HTTP_QUERY_STATUS_CODE, status_buf, &status_size, nullptr))
            status = std::strtoul(status_buf, nullptr, 10);
          char buf[160];
          std::snprintf(buf, sizeof(buf), "%lu", status);
          result = std::string("QuarmChar-Exporter: upload FAILED (importer HTTP ") + buf +
                   "). Verify the account name exists on Vanguard.";
          OutputDebugStringA(("[QuarmChar-Exporter] importer response: " + response.substr(0, 512) + "\n").c_str());
        }
      }
      if (post_req) InternetCloseHandle(post_req);
    }
    InternetCloseHandle(connect);
  }
  InternetCloseHandle(session);
  Diag::SetStage("UploadThread.Done");
  FinishUpload(result.find("FAILED") == std::string::npos, result);
}

}  // namespace

bool StartUpload(std::string account_name, std::string character_text, std::string spellbook_text,
                 std::string popflags_text, std::string keys_text, std::string character_filename,
                 std::string spellbook_filename, std::string popflags_filename, std::string keys_filename) {
  {
    std::lock_guard<std::mutex> lock(g_upload_mutex);
    if (g_upload.active) return false;
    g_upload.active = true;
    g_upload.finished = false;
    g_upload.message.clear();
  }
  std::thread([account_name = std::move(account_name), character_text = std::move(character_text),
               spellbook_text = std::move(spellbook_text), popflags_text = std::move(popflags_text),
               keys_text = std::move(keys_text), character_filename = std::move(character_filename),
               spellbook_filename = std::move(spellbook_filename),
               popflags_filename = std::move(popflags_filename),
               keys_filename = std::move(keys_filename)]() mutable {
    DoUpload(std::move(account_name), std::move(character_text), std::move(spellbook_text),
             std::move(popflags_text), std::move(keys_text), std::move(character_filename),
             std::move(spellbook_filename), std::move(popflags_filename), std::move(keys_filename));
  }).detach();
  return true;
}

void PollUpload() {
  std::string message;
  {
    std::lock_guard<std::mutex> lock(g_upload_mutex);
    if (!g_upload.active || !g_upload.finished) return;
    message = g_upload.message;
    g_upload.active = false;
    g_upload.finished = false;
    g_upload.message.clear();
  }
  if (!message.empty()) {
    Diag::SetStage("PollUpload.Print");
    Client::print_chat("%s", message.c_str());
  }
}

}  // namespace QuarmCharExporter
