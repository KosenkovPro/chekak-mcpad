/**
 * The window of the update of the application.
 *
 * The shell owns the rules: which file belongs to this platform, whether the
 * checksum of the downloaded bytes matches the release and how the file of the
 * running application is replaced. The window only shows where the update
 * stands and asks before anything is downloaded or replaced.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { errorMessage } from "../bridge/errors.ts";
import { bridge } from "../bridge/index.ts";
import type { DownloadedFile, UpdateProgress, UpdateStatus } from "../bridge/index.ts";
import { formatSize, progressPercent, shortDigest } from "../workspace/update.ts";

export interface UpdateDialogProps {
  /** Whether the window is open. */
  open: boolean;
  /** The answer of the last check, when there is one. */
  status: UpdateStatus | null;
  /** Whether the repository is asked again when the window opens. */
  checkOnOpen: boolean;
  /** The answer of a check the window made. */
  onStatus: (status: UpdateStatus) => void;
  /** Writes what is not saved and replaces the application. */
  onApply: () => Promise<void>;
  /** The user closed the window. */
  onClose: () => void;
}

/** Where the update stands. */
type Phase = "checking" | "idle" | "downloading" | "applying" | "error";

/** The step that failed last. */
type Failed = "check" | "download" | "apply";

/** The name of a file in a path. */
function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The window of the update of the application. */
export function UpdateDialog({
  open,
  status,
  checkOnOpen,
  onStatus,
  onApply,
  onClose,
}: UpdateDialogProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [failed, setFailed] = useState<Failed>("check");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<UpdateProgress>({ received: 0, total: null });
  const [file, setFile] = useState<DownloadedFile | null>(null);
  const [cancelling, setCancelling] = useState(false);
  /** Whether the user stopped the download that is running. */
  const stopped = useRef(false);
  /**
   * The number of the step that is running. An answer of an earlier step is
   * dropped, so a window that was opened twice never shows the older answer.
   */
  const step = useRef(0);

  const check = useCallback(async () => {
    const ticket = ++step.current;
    setPhase("checking");
    setError("");
    try {
      const answer = await bridge.updateCheck();
      if (step.current !== ticket) return;
      onStatus(answer);
      setPhase("idle");
    } catch (failure) {
      if (step.current !== ticket) return;
      setFailed("check");
      setError(errorMessage(failure));
      setPhase("error");
    }
  }, [onStatus]);

  const download = useCallback(async () => {
    const ticket = ++step.current;
    stopped.current = false;
    setCancelling(false);
    setPhase("downloading");
    setError("");
    setProgress({ received: 0, total: null });
    try {
      const downloaded = await bridge.updateDownload();
      if (step.current !== ticket) return;
      setFile(downloaded);
      setPhase("idle");
    } catch (failure) {
      if (step.current !== ticket) return;
      // A download the user stopped is not a failure: the window stays on the
      // release, which can be downloaded again.
      if (stopped.current) {
        setPhase("idle");
        return;
      }
      setFailed("download");
      setError(errorMessage(failure));
      setPhase("error");
    }
  }, []);

  const apply = useCallback(async () => {
    const ticket = ++step.current;
    setPhase("applying");
    setError("");
    try {
      await onApply();
    } catch (failure) {
      if (step.current !== ticket) return;
      setFailed("apply");
      setError(errorMessage(failure));
      setPhase("error");
    }
  }, [onApply]);

  const cancel = useCallback(() => {
    stopped.current = true;
    setCancelling(true);
    void bridge.updateCancelDownload();
  }, []);

  // The repository is asked every time the window is opened by the button.
  useEffect(() => {
    if (open && checkOnOpen) void check();
  }, [check, checkOnOpen, open]);

  useEffect(() => {
    if (!open) return;
    return bridge.onUpdateProgress((next) => setProgress(next));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      // A download that is running is stopped before the window goes away; a
      // replacement that is running leaves the window alone.
      if (phase === "downloading") {
        cancel();
      } else if (phase !== "applying") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [cancel, onClose, open, phase]);

  if (!open) return null;

  const percent = progressPercent(progress.received, progress.total);
  const retry = () => {
    if (failed === "check") void check();
    else if (failed === "download") void download();
    else void apply();
  };

  let title = "Обновление MCPad";
  let body: ReactNode = null;
  let actions: ReactNode = null;

  if (phase === "checking") {
    title = "Проверка обновлений";
    body = <p className="app-update-text">Спрашиваю последний релиз в репозитории GitHub…</p>;
    actions = (
      <button type="button" onClick={onClose}>
        Отмена
      </button>
    );
  } else if (phase === "downloading") {
    title = "Загрузка обновления";
    body = (
      <>
        <p className="app-update-text">
          {status?.state === "available" ? status.asset : "Файл релиза"}
        </p>
        <div
          className="app-update-progress"
          role="progressbar"
          aria-valuenow={percent ?? undefined}
        >
          <div className="app-update-progress-bar" style={{ width: `${percent ?? 0}%` }} />
        </div>
        <p className="app-update-text">
          {percent !== null && progress.total !== null
            ? `${percent}% · ${formatSize(progress.received)} из ${formatSize(progress.total)}`
            : formatSize(progress.received)}
        </p>
      </>
    );
    actions = (
      <button type="button" onClick={cancel} disabled={cancelling}>
        {cancelling ? "Останавливаю…" : "Отмена"}
      </button>
    );
  } else if (phase === "applying") {
    title = "Обновление";
    body = (
      <p className="app-update-text">
        {bridge.kind === "browser"
          ? "Стенд: в настольном приложении здесь файл заменяется и приложение запускается заново."
          : "MCPad закрывается, файл приложения заменяется, приложение запускается заново."}
      </p>
    );
  } else if (phase === "error") {
    title =
      failed === "check"
        ? "Не удалось проверить обновления"
        : failed === "download"
          ? "Не удалось скачать обновление"
          : "Не удалось обновить приложение";
    body = <p className="app-update-error">{error}</p>;
    actions = (
      <>
        <button type="button" onClick={onClose}>
          Закрыть
        </button>
        <button type="button" className="app-update-primary" onClick={retry}>
          Повторить
        </button>
      </>
    );
  } else if (file) {
    title = "Файл скачан и проверен";
    body = (
      <>
        <p className="app-update-text">
          Контрольная сумма совпала с суммой релиза. MCPad будет закрыт, файл приложения заменён,
          приложение запустится заново.
        </p>
        <dl className="app-update-rows">
          <dt>Файл</dt>
          <dd>{fileName(file.path)}</dd>
          <dt>Размер</dt>
          <dd>{formatSize(file.size)}</dd>
          <dt>SHA-256</dt>
          <dd>{shortDigest(file.digest)}</dd>
        </dl>
      </>
    );
    actions = (
      <>
        <button type="button" onClick={onClose}>
          Отмена
        </button>
        <button type="button" className="app-update-primary" onClick={() => void apply()}>
          Обновить и перезапустить
        </button>
      </>
    );
  } else if (status?.state === "available") {
    title = `Доступно обновление ${status.version}`;
    body = (
      <>
        <p className="app-update-text">
          Установлена версия {status.current}. Файл будет скачан из репозитория GitHub и применён
          только после того, как его контрольная сумма совпадёт с суммой релиза.
        </p>
        <dl className="app-update-rows">
          <dt>Файл</dt>
          <dd>{status.asset}</dd>
          <dt>Размер</dt>
          <dd>{formatSize(status.size)}</dd>
          <dt>SHA-256</dt>
          <dd>{shortDigest(status.digest)}</dd>
        </dl>
        {status.notes.trim().length > 0 && <pre className="app-update-notes">{status.notes}</pre>}
      </>
    );
    actions = (
      <>
        <button type="button" onClick={onClose}>
          Позже
        </button>
        <button type="button" className="app-update-primary" onClick={() => void download()}>
          Скачать
        </button>
      </>
    );
  } else if (status?.state === "unsupported") {
    title = `Доступно обновление ${status.latest}`;
    body = (
      <p className="app-update-text">
        Установлена версия {status.current}. Эта платформа не умеет заменять файл приложения:
        скачайте сборку со страницы релиза.
      </p>
    );
    actions = (
      <>
        <button type="button" onClick={onClose}>
          Закрыть
        </button>
        <button
          type="button"
          className="app-update-primary"
          onClick={() => void bridge.updateOpenPage(status.page)}
        >
          Открыть страницу релиза
        </button>
      </>
    );
  } else if (status?.state === "upToDate") {
    title = "Обновлений нет";
    body = (
      <p className="app-update-text">
        Установлена версия {status.current}. Последний релиз в репозитории — {status.latest}.
      </p>
    );
    actions = (
      <button type="button" onClick={onClose}>
        Закрыть
      </button>
    );
  } else {
    body = <p className="app-update-text">Спросить репозиторий о новом релизе?</p>;
    actions = (
      <>
        <button type="button" onClick={onClose}>
          Закрыть
        </button>
        <button type="button" className="app-update-primary" onClick={() => void check()}>
          Проверить
        </button>
      </>
    );
  }

  return (
    <div className="app-modal" role="dialog" aria-modal="true" aria-label="Обновление MCPad">
      <div className="app-update">
        <h2 className="app-update-title">{title}</h2>
        {body}
        {actions && <div className="app-update-actions">{actions}</div>}
      </div>
    </div>
  );
}
