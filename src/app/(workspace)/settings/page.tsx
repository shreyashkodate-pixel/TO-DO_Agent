import { VoiceSettingsForm } from "@/components/voice/voice-settings-form";
import { SensorySettingsForm } from "@/components/sensory/sensory-settings-form";

export default function SettingsPage() {
  return (
    <section className="flex flex-col gap-6">
      <header className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
        <div>
          <p className="text-[11px] font-medium text-[var(--fg-muted)]">PREFERENCES</p>
          <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
            Settings
          </h1>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-5">
          <VoiceSettingsForm idPrefix="settings-voice" />
        </div>

        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-5">
          <SensorySettingsForm showDensity />
        </div>
      </div>
    </section>
  );
}
