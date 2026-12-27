import { FormEvent, useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { EditIcon, PlusIcon } from '../components/icons';

type IntervalPreset = {
  id: string;
  name: string;
  description: string;
  onSeconds: number;
  offSeconds: number;
  minutes: number;
};

type TimerState = {
  remaining: number;
  phase: 'work' | 'rest';
  phaseRemaining: number;
  running: boolean;
};

type PresetEditorState = {
  id: string | null;
  name: string;
  description: string;
  onSeconds: string;
  offSeconds: string;
  minutes: string;
};

const defaultPresets: IntervalPreset[] = [
  { id: 'starter', name: 'Easy start', description: 'Gentle pace', onSeconds: 20, offSeconds: 40, minutes: 5 },
  { id: 'balanced', name: 'Balanced', description: 'Even intervals', onSeconds: 30, offSeconds: 30, minutes: 10 },
  { id: 'steady', name: 'Steady burn', description: 'Longer effort', onSeconds: 45, offSeconds: 15, minutes: 12 },
  { id: 'quick', name: 'Quick set', description: 'Short and snappy', onSeconds: 20, offSeconds: 10, minutes: 4 }
];

const presetsStorageKey = 'cozyfood.fitness.presets';

const getAudioContextConstructor = () => {
  const safariWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? safariWindow.webkitAudioContext;
};

const isIntervalPreset = (value: unknown): value is IntervalPreset => {
  if (!value || typeof value !== 'object') return false;
  const preset = value as Partial<IntervalPreset>;
  return (
    typeof preset.id === 'string' &&
    typeof preset.name === 'string' &&
    typeof preset.description === 'string' &&
    Number.isInteger(preset.onSeconds) && preset.onSeconds! >= 1 && preset.onSeconds! <= 599 &&
    Number.isInteger(preset.offSeconds) && preset.offSeconds! >= 1 && preset.offSeconds! <= 599 &&
    Number.isInteger(preset.minutes) && preset.minutes! >= 1 && preset.minutes! <= 180
  );
};

const loadPresets = (): IntervalPreset[] => {
  try {
    const stored = window.localStorage.getItem(presetsStorageKey);
    if (!stored) return defaultPresets;

    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return defaultPresets;

    const validPresets = parsed.filter(isIntervalPreset);
    const savedById = new Map(validPresets.map((preset) => [preset.id, preset]));
    const defaultIds = new Set(defaultPresets.map((preset) => preset.id));
    return [
      ...defaultPresets.map((preset) => savedById.get(preset.id) ?? preset),
      ...validPresets.filter((preset) => !defaultIds.has(preset.id))
    ];
  } catch {
    return defaultPresets;
  }
};

const formatTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainder = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder}`;
};

const selectEnglishVoice = (voices: SpeechSynthesisVoice[]) =>
  voices.find((voice) => /^en-US$/i.test(voice.lang) && voice.default) ??
  voices.find((voice) => /^en(-|_)/i.test(voice.lang) && voice.default) ??
  voices.find((voice) => /^en(-|_)/i.test(voice.lang)) ??
  voices.find((voice) => voice.default);

const initialPreset = defaultPresets[1];

export const FitnessPage = () => {
  const [presets, setPresets] = useState<IntervalPreset[]>(loadPresets);
  const [selectedPreset, setSelectedPreset] = useState(initialPreset.id);
  const [onSeconds, setOnSeconds] = useState(initialPreset.onSeconds);
  const [offSeconds, setOffSeconds] = useState(initialPreset.offSeconds);
  const [minutes, setMinutes] = useState(initialPreset.minutes);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [beepEnabled, setBeepEnabled] = useState(true);
  const [voiceTestStatus, setVoiceTestStatus] = useState('');
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [presetEditor, setPresetEditor] = useState<PresetEditorState | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const lastSpokenPhaseRef = useRef<'work' | 'rest' | null>(null);
  const voiceTestTimeoutRef = useRef<number | null>(null);
  const [timer, setTimer] = useState<TimerState>({
    remaining: initialPreset.minutes * 60,
    phase: 'work',
    phaseRemaining: initialPreset.onSeconds,
    running: false
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(presetsStorageKey, JSON.stringify(presets));
    } catch {
      // Storage may be unavailable in private browsing contexts.
    }
  }, [presets]);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;

    const synthesis = window.speechSynthesis;
    const refreshVoices = () => setAvailableVoices(synthesis.getVoices());
    refreshVoices();
    synthesis.addEventListener('voiceschanged', refreshVoices);
    return () => synthesis.removeEventListener('voiceschanged', refreshVoices);
  }, []);

  useEffect(() => {
    if (!timer.running) return undefined;

    const intervalId = window.setInterval(() => {
      setTimer((current) => {
        if (current.remaining <= 1) {
          return { ...current, remaining: 0, phaseRemaining: 0, running: false };
        }

        if (current.phaseRemaining <= 1) {
          const nextPhase = current.phase === 'work' ? 'rest' : 'work';
          return {
            ...current,
            remaining: current.remaining - 1,
            phase: nextPhase,
            phaseRemaining: nextPhase === 'work' ? onSeconds : offSeconds
          };
        }

        return {
          ...current,
          remaining: current.remaining - 1,
          phaseRemaining: current.phaseRemaining - 1
        };
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [timer.running, onSeconds, offSeconds]);

  useEffect(() => {
    if (!('speechSynthesis' in window) || !timer.running || !voiceEnabled) return;
    if (lastSpokenPhaseRef.current === timer.phase) return undefined;

    window.speechSynthesis.resume();
    const announcement = new SpeechSynthesisUtterance(timer.phase === 'work' ? 'Work' : 'Rest');
    const voice = selectEnglishVoice(window.speechSynthesis.getVoices().length
      ? window.speechSynthesis.getVoices()
      : availableVoices);
    announcement.lang = voice?.lang ?? 'en-US';
    announcement.volume = 1;
    if (voice) announcement.voice = voice;
    window.speechSynthesis.speak(announcement);
    lastSpokenPhaseRef.current = timer.phase;
  }, [timer.running, timer.phase, timer.remaining, voiceEnabled, availableVoices]);

  useEffect(() => {
    if (!voiceEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, [voiceEnabled]);

  const playBeep = () => {
    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) return;

    audioContextRef.current ??= new AudioContextConstructor();
    const audioContext = audioContextRef.current;
    const play = () => {
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      volume.gain.value = 0.2;
      oscillator.connect(volume);
      volume.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.18);
    };

    if (audioContext.state === 'running') {
      play();
    } else {
      void audioContext.resume().then(() => {
        if (audioContext.state === 'running') play();
      }).catch(() => undefined);
    }
  };

  const testVoice = () => {
    if (!('speechSynthesis' in window)) {
      setVoiceTestStatus('Speech is not supported by this browser.');
      return;
    }

    if (voiceTestTimeoutRef.current !== null) {
      window.clearTimeout(voiceTestTimeoutRef.current);
    }

    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    const announcement = new SpeechSynthesisUtterance('Voice test. Work. Rest.');
    const voices = window.speechSynthesis.getVoices();
    const voice = selectEnglishVoice(voices.length ? voices : availableVoices);
    announcement.lang = voice?.lang ?? 'en-US';
    announcement.volume = 1;
    if (voice) announcement.voice = voice;
    announcement.onstart = () => {
      if (voiceTestTimeoutRef.current !== null) window.clearTimeout(voiceTestTimeoutRef.current);
      setVoiceTestStatus(
        `Safari started voice playback using ${voice?.name ?? 'the system default'} (${voice?.lang ?? 'voice not listed'}).`
      );
    };
    announcement.onerror = (event) => {
      if (voiceTestTimeoutRef.current !== null) window.clearTimeout(voiceTestTimeoutRef.current);
      setVoiceTestStatus(`Safari could not play voice: ${event.error}.`);
    };
    announcement.onend = () => {
      if (voiceTestTimeoutRef.current !== null) window.clearTimeout(voiceTestTimeoutRef.current);
    };

    setVoiceTestStatus(
      voices.length || availableVoices.length
        ? `Requesting voice test with ${voice?.name ?? 'the system default'}...`
        : 'No system voices are listed yet; requesting the system default voice...'
    );
    window.speechSynthesis.speak(announcement);
    voiceTestTimeoutRef.current = window.setTimeout(() => {
      setVoiceTestStatus('Safari did not confirm voice playback.');
      voiceTestTimeoutRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    if (timer.running && beepEnabled && timer.phaseRemaining === 5) playBeep();
  }, [timer.running, timer.phaseRemaining, beepEnabled]);

  const selectPreset = (preset: IntervalPreset) => {
    setSelectedPreset(preset.id);
    setOnSeconds(preset.onSeconds);
    setOffSeconds(preset.offSeconds);
    setMinutes(preset.minutes);
    setTimer({
      remaining: preset.minutes * 60,
      phase: 'work',
      phaseRemaining: preset.onSeconds,
      running: false
    });
  };

  const openPresetEditor = (preset?: IntervalPreset) => {
    setPresetEditor({
      id: preset?.id ?? null,
      name: preset?.name ?? '',
      description: preset?.description ?? '',
      onSeconds: String(preset?.onSeconds ?? onSeconds),
      offSeconds: String(preset?.offSeconds ?? offSeconds),
      minutes: String(preset?.minutes ?? minutes)
    });
  };

  const savePreset = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!presetEditor) return;

    const nextPreset: IntervalPreset = {
      id: presetEditor.id ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: presetEditor.name.trim(),
      description: presetEditor.description.trim() || 'Custom interval',
      onSeconds: Number(presetEditor.onSeconds),
      offSeconds: Number(presetEditor.offSeconds),
      minutes: Number(presetEditor.minutes)
    };

    if (!nextPreset.name || !isIntervalPreset(nextPreset)) return;
    setPresets((current) =>
      presetEditor.id
        ? current.map((preset) => (preset.id === presetEditor.id ? nextPreset : preset))
        : [...current, nextPreset]
    );
    selectPreset(nextPreset);
    setPresetEditor(null);
  };

  const updateSettings = (nextOn: number, nextOff: number, nextMinutes: number) => {
    setSelectedPreset('custom');
    setOnSeconds(nextOn);
    setOffSeconds(nextOff);
    setMinutes(nextMinutes);
    setTimer({
      remaining: nextMinutes * 60,
      phase: 'work',
      phaseRemaining: nextOn,
      running: false
    });
  };

  const startOrResume = () => {
    const AudioContextConstructor = getAudioContextConstructor();
    if (beepEnabled && AudioContextConstructor) {
      audioContextRef.current ??= new AudioContextConstructor();
      void audioContextRef.current.resume();
    }

    if (voiceEnabled && 'speechSynthesis' in window) {
      const phaseToAnnounce = timer.remaining === 0 ? 'work' : timer.phase;
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      const announcement = new SpeechSynthesisUtterance(phaseToAnnounce === 'work' ? 'Work' : 'Rest');
      announcement.lang = 'en-US';
      announcement.volume = 1;
      window.speechSynthesis.speak(announcement);
      lastSpokenPhaseRef.current = phaseToAnnounce;
    }

    if (timer.remaining === 0) {
      setTimer({
        remaining: minutes * 60,
        phase: 'work',
        phaseRemaining: onSeconds,
        running: true
      });
      return;
    }
    setTimer((current) => ({ ...current, running: true }));
  };

  const reset = () => {
    setTimer({
      remaining: minutes * 60,
      phase: 'work',
      phaseRemaining: onSeconds,
      running: false
    });
  };

  const isComplete = timer.remaining === 0;
  const progress = ((minutes * 60 - timer.remaining) / (minutes * 60)) * 100;

  return (
    <section className="space-y-5 animate-fadeIn">
      <header>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-leaf">Move at your pace</p>
            <h2 className="font-display text-2xl text-ink">Fitness intervals</h2>
            <p className="text-sm text-ink/70">Set a rhythm, then let the timer guide each round.</p>
          </div>
          <Button type="button" size="sm" variant="soft" disabled={timer.running} onClick={() => openPresetEditor()}>
            <PlusIcon className="mr-1 h-4 w-4" /> Add preset
          </Button>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {presets.map((preset) => (
          <div
            key={preset.id}
            className={`rounded-cozy border p-4 text-left transition-colors ${
              selectedPreset === preset.id
                ? 'border-leaf bg-mint shadow-floaty'
                : 'border-cream/80 bg-fog hover:bg-white'
            }`}
          >
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => selectPreset(preset)}
                disabled={timer.running}
                aria-pressed={selectedPreset === preset.id}
                className="min-w-0 flex-1 text-left disabled:cursor-not-allowed"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-display text-lg text-ink">{preset.name}</span>
                  <span className="shrink-0 text-xs font-bold text-ink/60">{preset.minutes} min</span>
                </span>
                <span className="mt-1 block text-sm text-ink/70">{preset.description}</span>
                <span className="mt-3 block text-sm font-semibold text-ink">
                  {preset.onSeconds}s on <span className="px-1 text-ink/40">/</span> {preset.offSeconds}s off
                </span>
              </button>
              <button
                type="button"
                title={`Edit ${preset.name}`}
                aria-label={`Edit ${preset.name}`}
                disabled={timer.running}
                onClick={() => openPresetEditor(preset)}
                className="rounded-full p-2 text-ink/60 transition-colors hover:bg-white hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <EditIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {presetEditor && (
        <Card>
          <h3 className="font-display text-lg text-ink">
            {presetEditor.id ? 'Edit preset' : 'Add a preset'}
          </h3>
          <form className="mt-3 space-y-3" onSubmit={savePreset}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-ink/70">
                Preset name
                <Input
                  className="mt-1"
                  required
                  maxLength={32}
                  value={presetEditor.name}
                  onChange={(event) => setPresetEditor((current) => current && ({ ...current, name: event.target.value }))}
                />
              </label>
              <label className="text-sm font-semibold text-ink/70">
                Description
                <Input
                  className="mt-1"
                  maxLength={48}
                  value={presetEditor.description}
                  onChange={(event) => setPresetEditor((current) => current && ({ ...current, description: event.target.value }))}
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="text-sm font-semibold text-ink/70">
                On (sec)
                <Input
                  className="mt-1"
                  type="number"
                  min="1"
                  max="599"
                  required
                  value={presetEditor.onSeconds}
                  onChange={(event) => setPresetEditor((current) => current && ({ ...current, onSeconds: event.target.value }))}
                />
              </label>
              <label className="text-sm font-semibold text-ink/70">
                Off (sec)
                <Input
                  className="mt-1"
                  type="number"
                  min="1"
                  max="599"
                  required
                  value={presetEditor.offSeconds}
                  onChange={(event) => setPresetEditor((current) => current && ({ ...current, offSeconds: event.target.value }))}
                />
              </label>
              <label className="text-sm font-semibold text-ink/70">
                Total (min)
                <Input
                  className="mt-1"
                  type="number"
                  min="1"
                  max="180"
                  required
                  value={presetEditor.minutes}
                  onChange={(event) => setPresetEditor((current) => current && ({ ...current, minutes: event.target.value }))}
                />
              </label>
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="sm">Save preset</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPresetEditor(null)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <h3 className="font-display text-lg text-ink">Customize your round</h3>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <label className="text-sm font-semibold text-ink/70">
            On (sec)
            <Input
              className="mt-1"
              type="number"
              min="1"
              max="599"
              value={onSeconds}
              disabled={timer.running}
              onChange={(event) => updateSettings(Math.max(1, Number(event.target.value) || 1), offSeconds, minutes)}
            />
          </label>
          <label className="text-sm font-semibold text-ink/70">
            Off (sec)
            <Input
              className="mt-1"
              type="number"
              min="1"
              max="599"
              value={offSeconds}
              disabled={timer.running}
              onChange={(event) => updateSettings(onSeconds, Math.max(1, Number(event.target.value) || 1), minutes)}
            />
          </label>
          <label className="text-sm font-semibold text-ink/70">
            Total (min)
            <Input
              className="mt-1"
              type="number"
              min="1"
              max="180"
              value={minutes}
              disabled={timer.running}
              onChange={(event) => updateSettings(onSeconds, offSeconds, Math.max(1, Number(event.target.value) || 1))}
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 border-t border-cream/80 pt-3 text-sm font-semibold text-ink/80">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-leaf"
              checked={voiceEnabled}
              onChange={(event) => setVoiceEnabled(event.target.checked)}
            />
            Voice cues: work / rest
          </label>
          <Button type="button" size="sm" variant="ghost" onClick={testVoice}>
            Test voice
          </Button>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-leaf"
              checked={beepEnabled}
              onChange={(event) => {
                const AudioContextConstructor = getAudioContextConstructor();
                if (event.target.checked && AudioContextConstructor) {
                  audioContextRef.current ??= new AudioContextConstructor();
                  void audioContextRef.current.resume();
                }
                setBeepEnabled(event.target.checked);
              }}
            />
            Beep at 5 seconds
          </label>
          <Button type="button" size="sm" variant="ghost" onClick={playBeep}>
            Test sound
          </Button>
        </div>
        {voiceTestStatus && (
          <p className="mt-3 text-sm text-ink/70" role="status" aria-live="polite">
            {voiceTestStatus}
          </p>
        )}
      </Card>

      <Card className={`text-center ${timer.phase === 'work' ? 'bg-mint/80' : 'bg-peach/70'}`}>
        <p className="text-sm font-bold uppercase tracking-wide text-ink/60">
          {isComplete ? 'Session complete' : timer.phase === 'work' ? 'Work' : 'Rest'}
        </p>
        <p className="my-2 font-display text-6xl tabular-nums text-ink" aria-live="polite">
          {isComplete ? '00:00' : formatTime(timer.phaseRemaining)}
        </p>
        <p className="text-sm text-ink/70">{formatTime(timer.remaining)} left in session</p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/70" aria-label={`${Math.round(progress)}% complete`}>
          <div className="h-full rounded-full bg-leaf transition-[width] duration-500" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-5 flex justify-center gap-3">
          <Button type="button" onClick={startOrResume} disabled={timer.running}>
            {isComplete ? 'Start again' : timer.running ? 'Running' : timer.remaining < minutes * 60 ? 'Resume' : 'Start'}
          </Button>
          {timer.running && (
            <Button type="button" variant="soft" onClick={() => setTimer((current) => ({ ...current, running: false }))}>
              Pause
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={reset}>Reset</Button>
        </div>
      </Card>
    </section>
  );
};