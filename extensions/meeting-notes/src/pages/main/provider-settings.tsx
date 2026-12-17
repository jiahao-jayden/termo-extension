import { settings } from "@termo/extension/page";
import { Badge, Button, Icon, Input, Popover, Select, Spinner } from "@termo/extension/ui";
import { useRef, useState } from "react";
import type { ProviderInfo } from "../../contract";
import { ASR_PROVIDER_PRESETS } from "../../transcription/presets";
import { backend, type useMeetings } from "./use-meetings";

const PROTOCOL_LABELS: Record<string, string> = {
  "openai-audio": "OpenAI / OpenRouter STT",
  "openai-multimodal": "Multimodal Audio",
  "foundry-speech": "Microsoft Foundry",
  "elevenlabs-realtime": "ElevenLabs Scribe",
};

const options = [
  { value: "custom", label: "自定义服务" },
  ...ASR_PROVIDER_PRESETS.map(({ id, label }) => ({ value: id, label })),
];

type ProviderSettingsProps = {
  failed: boolean;
  providerInfo: ProviderInfo | undefined;
  busy: boolean;
  runAction: ReturnType<typeof useMeetings>["runAction"];
};

export function ProviderSettings({ providerInfo, failed, busy, runAction }: ProviderSettingsProps) {
  const [open, setOpen] = useState(false);
  const keyField = useRef<HTMLInputElement>(null);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      aria-label="语音转写配置"
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label="语音转写凭据与模型配置">
          <Icon name="key" />
          {providerInfo && !providerInfo.configured && <span className="mn-notify-dot" />}
        </Button>
      }
    >
      {failed && <p role="alert">无法获取转写配置，正在重试。</p>}
      {!failed && !providerInfo && <Spinner label="正在加载转写配置" />}
      {!failed && providerInfo && (
        <div className="mn-key-popover">
          <div className="mn-key-header">
            <strong>语音转写 API Key</strong>
            <Badge variant={providerInfo.configured ? "success" : "warning"}>
              {providerInfo.configured ? "已配置" : "未配置"}
            </Badge>
          </div>
          <Select
            aria-label="转写服务预设"
            value={providerInfo.preset}
            disabled={busy}
            options={options}
            onValueChange={(preset) => {
              if (keyField.current) keyField.current.value = "";
              runAction(() => settings.update("preset", preset));
            }}
          />
          <div className="mn-key-meta">
            {providerInfo.origin ?? "请在扩展设置中填写转写服务地址"}
            <br />
            {PROTOCOL_LABELS[providerInfo.protocol] ?? providerInfo.protocol} · {providerInfo.model}{" "}
            · {providerInfo.timing === "realtime" ? "实时转写" : "手动确认"}
          </div>
          <form
            key={providerInfo.origin}
            className="mn-key-row"
            onSubmit={(event) => {
              event.preventDefault();
              const input = keyField.current;
              if (busy || !input?.value.trim() || !providerInfo.origin) return;
              const saving = backend.saveApiKey({
                apiKey: input.value.trim(),
                origin: providerInfo.origin,
              });
              input.value = "";
              void runAction(async () => {
                await saving;
                setOpen(false);
              }, "API Key 已保存到系统钥匙串");
            }}
          >
            <Input
              disabled={!providerInfo.origin || busy}
              type="password"
              ref={keyField}
              required
              autoComplete="off"
              placeholder={providerInfo.configured ? "输入新 Key 以替换" : "粘贴 API Key"}
              aria-label="语音转写 API Key"
            />
            <Button type="submit" variant="outline" disabled={busy || !providerInfo.origin}>
              保存
            </Button>
          </form>
        </div>
      )}
    </Popover>
  );
}
