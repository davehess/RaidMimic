#pragma once
// Crash diagnostics: a vectored exception handler appends the faulting
// stage (see SetStage) plus exception details to QuarmChar-Exporter-crash.log in the
// game directory, where the player can find/send it after a crash.
namespace QuarmCharExporter {
namespace Diag {

void InstallCrashHandler();
void SetStage(const char *stage);  // string literal only; cheap atomic store

}  // namespace Diag
}  // namespace QuarmCharExporter
