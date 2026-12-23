import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { actionLabels, type ActionType } from "@/utils/moderationActions";
import { Pager, QueueError, staffRequest } from "./shared";
import styles from "./staff.module.css";

type Person = { discord_id: string | null; username: string | null } | null;
export interface ModerationAction {
  id: string;
  type: ActionType;
  description: string | null;
  internal_note: string;
  created_at: string;
  expires_at: string | null;
  repealed_at: string | null;
  member: Person;
  created_by: Person;
  repealed_by: Person;
}

const name = (person: Person) =>
  person?.username ?? person?.discord_id ?? "Unknown";
const when = (date: string) => new Date(date).toLocaleString();

function ActionCard({ action }: Readonly<{ action: ModerationAction }>) {
  const label = actionLabels[action.type] ?? action.type;
  const details = [
    ["Internal note", action.internal_note],
    ["Message sent to the member", action.description],
    ["Expires", action.expires_at && when(action.expires_at)],
    [
      "Repealed",
      action.repealed_at &&
        `${when(action.repealed_at)} by ${name(action.repealed_by)}`,
    ],
  ];
  return (
    <article
      className="rounded-2xl border border-line bg-surface p-[20px]"
      aria-label={`${label}: ${name(action.member)}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="m-0 text-xl text-ink">{name(action.member)}</h2>
          <p className="m-0 text-sm text-mute">
            {action.member?.discord_id ?? "No linked Discord account"} · by{" "}
            {name(action.created_by)} ·{" "}
            <time dateTime={action.created_at}>{when(action.created_at)}</time>
          </p>
        </div>
        <span className="rounded-full border border-line px-4 py-1 text-sm">
          {label}
        </span>
      </div>
      <dl className="mt-4 mb-0 grid gap-4">
        {details
          .filter(([, value]) => value)
          .map(([term, value]) => (
            <div key={term}>
              <dt className="mb-1 text-sm font-semibold text-ink">{term}</dt>
              <dd className="m-0 whitespace-pre-wrap break-words text-mute">
                {value}
              </dd>
            </div>
          ))}
      </dl>
    </article>
  );
}

export default function ModerationLog() {
  const [type, setType] = useState("");
  const [page, setPage] = useState(0);
  const log = useQuery<{ actions: ModerationAction[]; hasMore: boolean }>({
    queryKey: ["staff-moderation", type, page],
    queryFn: ({ signal }) =>
      staffRequest(
        `moderation?${new URLSearchParams({ ...(type && { type }), page: String(page) })}`,
        { signal },
      ),
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  return (
    <section className={styles.queue} aria-label="Moderation log">
      <div className="mb-[20px] flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1 text-sm text-mute">
          <span>Action type</span>
          <select
            className={styles.field}
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              setPage(0);
            }}
          >
            <option value="">All actions</option>
            {Object.entries(actionLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.button}
          disabled={log.isFetching}
          onClick={() => void log.refetch()}
        >
          Refresh log
        </button>
      </div>
      {log.isPending && <output className="block">Loading actions…</output>}
      {log.isError && (
        <QueueError message={log.error.message} page="/team/moderation" />
      )}
      {log.isSuccess && (
        <>
          {log.data.actions.length === 0 && <p>No actions on this page.</p>}
          <div className="grid gap-4" aria-busy={log.isFetching}>
            {log.data.actions.map((action) => (
              <ActionCard key={action.id} action={action} />
            ))}
          </div>
          <Pager
            page={page}
            hasMore={log.data.hasMore}
            waiting={log.isFetching}
            onPage={setPage}
          />
        </>
      )}
    </section>
  );
}
