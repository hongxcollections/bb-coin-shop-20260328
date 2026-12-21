import { useState } from "react";
import {
  DEFAULT_JOA_ANSWER_TEMPLATES,
  DEFAULT_JOA_PRESET_SETTINGS,
  DEFAULT_JOA_QUESTIONS,
  JOA_PRESET_KEYS,
  normalizeJoaPresetSettings,
  type JoaPresetSettings,
  type PresetQuestion,
} from "@/lib/virtualShopHome";

interface Props {
  settings: JoaPresetSettings;
  onSave: (settings: JoaPresetSettings) => Promise<void> | void;
  saving?: boolean;
  idPrefix: string;
}

type Draft = Record<PresetQuestion, { question: string; answer: string }>;

function draftFromSettings(settings: JoaPresetSettings): Draft {
  const normalized = normalizeJoaPresetSettings(settings);
  const draft = {} as Draft;
  for (const key of JOA_PRESET_KEYS) {
    draft[key] = {
      question: normalized[key].question ?? DEFAULT_JOA_QUESTIONS[key],
      answer: normalized[key].answer ?? DEFAULT_JOA_ANSWER_TEMPLATES[key],
    };
  }
  return draft;
}

/**
 * 商戶設定：小編按鈕文字（只應喺 owner / super-admin 介面顯示）。
 * 三個掣逐個改問題同答案；改咗全店貨品頁跟新文字。
 * 答案入面 {價錢}／{存貨} 等自動標記由系統即時填入，刪走都會自動補返，
 * 商戶改唔到答錯價錢／存貨。可以逐個或全部回復預設。
 */
export default function JoaPresetSettingsEditor({ settings, onSave, saving, idPrefix }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFromSettings(settings));
  const [status, setStatus] = useState("");

  const buildSettings = (source: Draft): JoaPresetSettings => {
    const result = {} as JoaPresetSettings;
    for (const key of JOA_PRESET_KEYS) {
      const question = source[key].question.trim();
      const answer = source[key].answer.trim();
      result[key] = {
        question: question && question !== DEFAULT_JOA_QUESTIONS[key] ? question : null,
        answer: answer && answer !== DEFAULT_JOA_ANSWER_TEMPLATES[key] ? answer : null,
      };
    }
    return result;
  };

  const save = async (source: Draft, message: string) => {
    setStatus("");
    try {
      await onSave(buildSettings(source));
      setStatus(message);
    } catch {
      setStatus("儲存失敗，請再試一次。");
    }
  };

  const restoreOne = (key: PresetQuestion) => {
    setDraft((prev) => ({
      ...prev,
      [key]: { question: DEFAULT_JOA_QUESTIONS[key], answer: DEFAULT_JOA_ANSWER_TEMPLATES[key] },
    }));
    setStatus("已回復預設文字，撳「儲存小編文字」先會生效。");
  };

  const restoreAll = async () => {
    const defaults = draftFromSettings(DEFAULT_JOA_PRESET_SETTINGS);
    setDraft(defaults);
    await save(defaults, "已全部回復預設並儲存。");
  };

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3" data-testid={`${idPrefix}-joa-settings-editor`}>
      <button
        type="button"
        aria-expanded={open}
        data-testid={`${idPrefix}-joa-settings-toggle`}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 text-left text-sm font-bold text-amber-900"
      >
        <span>商戶設定：小編按鈕文字</span>
        <span aria-hidden="true">{open ? "收埋 ▴" : "展開 ▾"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <p className="text-xs leading-relaxed text-amber-900/80">
            三個掣可以逐個改問題同答案，改咗全店貨品頁一齊跟新文字。答案入面嘅
            <span className="font-mono">{" {貨品名} {位置} {價錢} {存貨} "}</span>
            係自動資料，會即時填入每件貨嘅資料；價錢同存貨刪走咗都會自動補返，唔會答錯。
          </p>
          {JOA_PRESET_KEYS.map((key) => (
            <fieldset key={key} className="space-y-2 rounded-xl bg-white/80 p-3" data-testid={`${idPrefix}-joa-setting-${key}`}>
              <legend className="px-1 text-xs font-bold text-stone-700">預設問題：{DEFAULT_JOA_QUESTIONS[key]}</legend>
              <label className="block text-xs font-semibold text-stone-600">
                問題文字（掣面顯示）
                <input
                  value={draft[key].question}
                  maxLength={40}
                  data-testid={`${idPrefix}-joa-question-${key}`}
                  onChange={(event) => setDraft((prev) => ({ ...prev, [key]: { ...prev[key], question: event.target.value } }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                />
              </label>
              <label className="block text-xs font-semibold text-stone-600">
                答案文字
                <textarea
                  value={draft[key].answer}
                  maxLength={500}
                  rows={3}
                  data-testid={`${idPrefix}-joa-answer-${key}`}
                  onChange={(event) => setDraft((prev) => ({ ...prev, [key]: { ...prev[key], answer: event.target.value } }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm leading-relaxed text-stone-900"
                />
              </label>
              <button
                type="button"
                data-testid={`${idPrefix}-joa-restore-${key}`}
                onClick={() => restoreOne(key)}
                className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
              >
                回復呢個預設
              </button>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              data-testid={`${idPrefix}-joa-settings-save`}
              onClick={() => void save(draft, "已儲存，全店貨品頁已跟新文字。")}
              className="rounded-full bg-amber-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? "儲存中…" : "儲存小編文字"}
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid={`${idPrefix}-joa-settings-restore-all`}
              onClick={() => void restoreAll()}
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50"
            >
              全部回復預設
            </button>
          </div>
          {status && <p role="status" className="text-xs font-semibold text-amber-900">{status}</p>}
        </div>
      )}
    </div>
  );
}
