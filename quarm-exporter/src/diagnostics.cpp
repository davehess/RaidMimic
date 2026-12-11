// Crash diagnostics, hardened after a first version black-screened the
// client at startup: a first-position vectored handler must do essentially
// nothing for exceptions it does not care about (the game raises/handles
// plenty of SEH exceptions during startup, and page-probe access violations
// must never trigger file I/O or module walks in exception context).
// This handler: passes everything through untouched except access
// violations that are plausibly ours (fault inside our module, or a stage
// breadcrumb our code set), logs at most once per process to a pre-opened
// file handle, and never recurses into itself.
#include "diagnostics.h"

#include <windows.h>

#include <atomic>
#include <cstdio>
#include <cstring>

namespace QuarmCharExporter {
namespace Diag {
namespace {

std::atomic<const char *> g_stage{"init"};
std::atomic<bool> g_installed{false};
std::atomic<bool> g_in_handler{false};
std::atomic<bool> g_logged{false};
HANDLE g_log = INVALID_HANDLE_VALUE;
DWORD g_base = 0;
DWORD g_size = 0;

constexpr DWORD kAccessViolation = 0xC0000005ul;

LONG WINAPI VectoredHandler(PEXCEPTION_POINTERS info) {
  if (g_in_handler.exchange(true)) return EXCEPTION_CONTINUE_SEARCH;
  LONG result = EXCEPTION_CONTINUE_SEARCH;

  EXCEPTION_RECORD *rec = info ? info->ExceptionRecord : nullptr;
  const DWORD code = rec ? rec->ExceptionCode : 0;
  const DWORD fault_addr = rec ? reinterpret_cast<DWORD>(rec->ExceptionAddress) : 0;

  if (code == kAccessViolation && !g_logged.load()) {
    const char *stage = g_stage.load();
    const bool fault_in_ours = g_base && fault_addr >= g_base && fault_addr < g_base + g_size;
    const bool stage_active = stage && std::strcmp(stage, "init") != 0;
    if (fault_in_ours || stage_active) {
      if (!g_logged.exchange(true)) {
        SYSTEMTIME st;
        GetLocalTime(&st);
        char buf[1024];
        const int len = std::snprintf(
            buf, sizeof(buf),
            "[%04d-%02d-%02d %02d:%02d:%02d] QuarmChar-Exporter crash: code=0x%08lx addr=0x%08lx module_offset=0x%08lx "
            "stage=%s tid=%lu\n",
            st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond, code, fault_addr,
            fault_in_ours ? (fault_addr - g_base) : 0ul, stage ? stage : "?", GetCurrentThreadId());
        if (len > 0) {
          OutputDebugStringA(buf);
          if (g_log != INVALID_HANDLE_VALUE) {
            DWORD written = 0;
            WriteFile(g_log, buf, static_cast<DWORD>(len), &written, nullptr);
            FlushFileBuffers(g_log);
          }
        }
      }
    }
  }

  g_in_handler.store(false);
  return result;
}

}  // namespace

void InstallCrashHandler() {
  if (g_installed.exchange(true)) return;

  // Pre-compute our module range and open the log now, so the handler itself
  // never has to call allocation/module-walking APIs in exception context.
  HMODULE ours = nullptr;
  if (GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                         reinterpret_cast<LPCSTR>(&InstallCrashHandler), &ours) &&
      ours) {
    g_base = reinterpret_cast<DWORD>(ours);
    const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(ours);
    if (dos->e_magic == IMAGE_DOS_SIGNATURE) {
      const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS *>(reinterpret_cast<const BYTE *>(ours) + dos->e_lfanew);
      if (nt->Signature == IMAGE_NT_SIGNATURE) g_size = nt->OptionalHeader.SizeOfImage;
    }
  }
  g_log = CreateFileA("QuarmChar-Exporter-crash.log", FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                      OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);

  AddVectoredExceptionHandler(1, VectoredHandler);
  OutputDebugStringA("[QuarmChar-Exporter] crash handler installed (log: QuarmChar-Exporter-crash.log)\n");
}

void SetStage(const char *stage) { g_stage.store(stage); }

}  // namespace Diag
}  // namespace QuarmCharExporter
