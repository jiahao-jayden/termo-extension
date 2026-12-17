import type { AsrProtocol } from "./types";

export type AsrProviderPreset = {
  id: string;
  label: string;
  protocol: AsrProtocol;
  defaultBaseUrl: string;
  defaultModel: string;
  supportsDiarization: boolean;
  supportsStreaming: boolean;
};

export const ASR_PROVIDER_PRESETS: readonly AsrProviderPreset[] = [
  {
    id: "microsoft-foundry-mai",
    label: "Microsoft Foundry (MAI-Transcribe-2.5)",
    protocol: "foundry-speech",
    defaultBaseUrl: "https://<resource>.cognitiveservices.azure.com",
    defaultModel: "MAI-Transcribe-2.5",
    supportsDiarization: true,
    supportsStreaming: false,
  },
  {
    id: "microsoft-vibevoice",
    label: "Microsoft VibeVoice-ASR (Foundry / vLLM)",
    protocol: "openai-multimodal",
    defaultBaseUrl: "https://<resource>.services.ai.azure.com/openai/v1",
    defaultModel: "VibeVoice-ASR",
    supportsDiarization: true,
    supportsStreaming: false,
  },
  {
    id: "elevenlabs-scribe",
    label: "ElevenLabs (Scribe v3 Live)",
    protocol: "elevenlabs-realtime",
    defaultBaseUrl: "wss://api.elevenlabs.io/v1/speech-to-text/realtime",
    defaultModel: "scribe_v3_live",
    supportsDiarization: true,
    supportsStreaming: true,
  },
  {
    id: "openrouter-stt",
    label: "OpenRouter STT",
    protocol: "openai-audio",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-transcribe",
    supportsDiarization: false,
    supportsStreaming: false,
  },
  {
    id: "openrouter-multimodal",
    label: "OpenRouter 多模态音频",
    protocol: "openai-multimodal",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    supportsDiarization: true,
    supportsStreaming: false,
  },
  {
    id: "openai",
    label: "OpenAI (gpt-4o-transcribe-diarize)",
    protocol: "openai-audio",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-transcribe-diarize",
    supportsDiarization: true,
    supportsStreaming: false,
  },
  {
    id: "groq",
    label: "Groq (whisper-large-v3-turbo)",
    protocol: "openai-audio",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "whisper-large-v3-turbo",
    supportsDiarization: false,
    supportsStreaming: false,
  },
  {
    id: "siliconflow",
    label: "硅基流动 (SenseVoice / TeleSpeechASR)",
    protocol: "openai-audio",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "FunAudioLLM/SenseVoiceSmall",
    supportsDiarization: false,
    supportsStreaming: false,
  },
  {
    id: "aliyun-qwen3-asr",
    label: "阿里云百炼 (Qwen3-ASR-Flash)",
    protocol: "openai-multimodal",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen3-asr-flash",
    supportsDiarization: false,
    supportsStreaming: false,
  },
];

export function findAsrPreset(id: string): AsrProviderPreset | undefined {
  return ASR_PROVIDER_PRESETS.find((preset) => preset.id === id);
}
