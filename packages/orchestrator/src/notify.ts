import { spawn } from "node:child_process";
import { getSettings } from "./settings.ts";

function psString(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

export function notifyWindows(title: string, body: string): void {
  if (process.platform !== "win32") return;
  const script = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $template.GetElementsByTagName('text')
$texts.Item(0).AppendChild($template.CreateTextNode(${psString(title.slice(0, 120))})) | Out-Null
$texts.Item(1).AppendChild($template.CreateTextNode(${psString(body.slice(0, 240))})) | Out-Null
$toast = [Windows.UI.Notifications.ToastNotification]::new($template)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('PAIT').Show($toast)
`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  spawn("powershell.exe", ["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", encoded], {
    windowsHide: true,
    stdio: "ignore",
    detached: true,
  }).unref();
}

export function notifyTakeover(botName: string, reason: string): void {
  if (!getSettings().notifyTakeover) return;
  notifyWindows("PAIT: нужен takeover", `${botName}: ${reason}`);
}

export function notifyApproval(summary: string): void {
  if (!getSettings().notifyTakeover) return;
  notifyWindows("PAIT: нужно подтверждение", summary);
}
