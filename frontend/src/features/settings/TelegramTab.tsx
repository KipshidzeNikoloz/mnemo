import { useState } from "react";
import { Check, Copy, Link2, Send, Unlink } from "lucide-react";
import {
  usePairTelegram,
  useRemoveTelegramBot,
  useSaveTelegramBot,
  useTelegramStatus,
  useUnlinkTelegram,
} from "../../api/queries";
import { ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { errorMessage } from "../../lib/utils";

export function TelegramTab() {
  const { data: status, isLoading } = useTelegramStatus();
  const pair = usePairTelegram();
  const unlink = useUnlinkTelegram();
  const saveBot = useSaveTelegramBot();
  const removeBot = useRemoveTelegramBot();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [botToken, setBotToken] = useState("");

  if (isLoading) return <PageLoader label="Loading Telegram status" />;

  const linked = Boolean(status?.linked ?? status?.telegram_linked);
  const username = status?.telegram_username ?? status?.username ?? null;
  const code = pair.data?.code ?? pair.data?.pair_code ?? status?.pair_code ?? null;
  const botUsername = pair.data?.bot_username ?? status?.bot_username ?? null;
  const deepLink = pair.data?.deep_link ?? null;
  const expiresAt = pair.data?.expires_at ?? status?.pair_expires_at ?? null;
  const botSource = status?.bot_source ?? (status?.bot_configured ? "server" : "none");
  const botConfigured = status?.bot_configured ?? botSource !== "none";
  const userBotConfigured = Boolean(status?.user_bot_configured ?? botSource === "user");
  const botTokenMasked = status?.bot_token_masked ?? null;
  const canSaveBot = botToken.trim().length > 0 && !saveBot.isPending;

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Clipboard access was denied.");
    }
  };

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="rounded-xl bg-sky-50 p-2 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
            <Send className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Telegram</h2>
            <p className="text-[11px] text-stone-400">
              Send notes to your journal straight from a chat.
            </p>
          </div>
        </div>

        <ErrorBanner message={error} />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span
            className={`chip inline-flex items-center gap-1 border ${
              linked
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-stone-200 bg-stone-50 text-stone-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            {linked ? "Linked" : "Not linked"}
          </span>
          {linked && username ? (
            <span className="text-xs text-stone-500 dark:text-stone-400">
              @{username}
            </span>
          ) : null}
        </div>

        <div className="mt-4 rounded-xl border border-stone-200 p-3 dark:border-stone-700">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
            Your bot
          </h3>

          {userBotConfigured ? (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-stone-700 dark:text-stone-200">
                Pairing uses your own bot
                {botUsername ? <span className="font-medium"> @{botUsername}</span> : null}.
              </p>
              {botTokenMasked ? (
                <p className="font-mono text-[11px] text-stone-400">{botTokenMasked}</p>
              ) : null}
              <button
                type="button"
                className="btn-danger"
                onClick={() =>
                  removeBot.mutate(undefined, {
                    onError: (err) => setError(errorMessage(err)),
                    onSuccess: () => setBotToken(""),
                  })
                }
                disabled={removeBot.isPending}
              >
                <Unlink className="h-4 w-4" />
                {removeBot.isPending ? "Removing…" : "Remove bot"}
              </button>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Removing your bot also unlinks your Telegram account, because it is tied to that
                bot's chat.
              </p>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              {botSource === "server" ? (
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  Using the server bot
                  {botUsername ? <span className="font-medium"> @{botUsername}</span> : null}; add
                  your own below.
                </p>
              ) : null}
              <label className="block">
                <span className="label">BotFather HTTP API token</span>
                <input
                  type="password"
                  value={botToken}
                  onChange={(event) => setBotToken(event.target.value)}
                  className="input font-mono text-xs"
                  placeholder="123456789:AA…"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  saveBot.mutate(botToken.trim(), {
                    onError: (err) => setError(errorMessage(err)),
                    onSuccess: () => setBotToken(""),
                  })
                }
                disabled={!canSaveBot}
              >
                <Send className="h-4 w-4" />
                {saveBot.isPending ? "Saving…" : "Save bot"}
              </button>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Create a bot with{" "}
                <a
                  href="https://t.me/BotFather"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-teal-700 hover:underline dark:text-teal-300"
                >
                  @BotFather
                </a>
                , then paste the HTTP API token here. The token is stored encrypted and never shown
                again.
              </p>
            </div>
          )}
        </div>

        {linked ? (
          <button
            type="button"
            className="btn-danger mt-4"
            onClick={() =>
              unlink.mutate(undefined, {
                onError: (err) => setError(errorMessage(err)),
              })
            }
            disabled={unlink.isPending}
          >
            <Unlink className="h-4 w-4" /> Unlink Telegram
          </button>
        ) : (
          <div className="mt-4 space-y-3">
            {botSource === "none" || !botConfigured ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                Telegram pairing is unavailable: no bot is configured. Add your own bot above, or
                ask the server admin to set{" "}
                <code className="rounded bg-amber-100 px-1 font-mono text-xs dark:bg-amber-900/60">
                  TELEGRAM_BOT_TOKEN
                </code>{" "}
                and restart the server.
              </div>
            ) : null}
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Generate a one-time code, then send it to the journal bot
              {botUsername ? <span className="font-medium"> @{botUsername}</span> : null}. Codes
              expire quickly.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() =>
                pair.mutate(undefined, {
                  onError: (err) => setError(errorMessage(err)),
                })
              }
              disabled={pair.isPending || !botConfigured}
            >
              <Send className="h-4 w-4" />
              {pair.isPending ? "Generating…" : "Generate pairing code"}
            </button>

            {code ? (
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-700 dark:bg-stone-800/50">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  Pairing code
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="select-all font-mono text-xl font-semibold tracking-widest text-stone-900 dark:text-stone-50">
                    {code}
                  </code>
                  <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={copy}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                {expiresAt ? (
                  <p className="mt-1 text-[11px] text-stone-400">
                    Expires {new Date(expiresAt).toLocaleString()}
                  </p>
                ) : null}
                {deepLink ? (
                  <div className="mt-3 space-y-1.5">
                    <a
                      href={deepLink}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary inline-flex"
                    >
                      <Send className="h-4 w-4" /> Open Telegram
                    </a>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      Press <strong>Start</strong>
                      {botUsername ? (
                        <>
                          {" "}
                          in the chat with{" "}
                          <span className="font-medium">@{botUsername}</span>
                        </>
                      ) : null}{" "}
                      — the pairing code is sent automatically.
                    </p>
                  </div>
                ) : null}
                <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                  {deepLink ? "Alternatively, send " : botUsername ? (
                    <>
                      Open{" "}
                      <a
                        href={`https://t.me/${botUsername}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-teal-700 hover:underline dark:text-teal-300"
                      >
                        @{botUsername}
                      </a>{" "}
                      and send{" "}
                    </>
                  ) : (
                    "Send "
                  )}
                  <code className="rounded bg-stone-200 px-1 dark:bg-stone-700">/link {code}</code>
                  {deepLink ? " to the bot instead." : " to your journal bot."}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
