import styles from "./staff.module.css";

export async function staffRequest(path: string, init?: RequestInit) {
  const response = await fetch(`/api/staff/${path}`, {
    ...init,
    cache: "no-store",
  });
  // Error responses such as 405 have no body, so a missing one falls back to a message.
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error ?? "Unable to load staff review.");
  return body;
}

// Signing in again returns to the given team page, or to the appeal queue.
export function QueueError({
  message,
  page,
}: Readonly<{ message: string; page?: string }>) {
  return (
    <div role="alert">
      <p>{message}</p>
      <form method="get" action="/api/staff/auth/login">
        {page && (
          <>
            <input type="hidden" name="to" value="team" />
            <input type="hidden" name="page" value={page} />
          </>
        )}
        <button type="submit" className={styles.button}>
          Sign in again
        </button>
      </form>
    </div>
  );
}

export function Pager({
  page,
  hasMore,
  waiting,
  onPage,
}: Readonly<{
  page: number;
  hasMore: boolean;
  waiting: boolean;
  onPage: (page: number) => void;
}>) {
  return (
    <div className="mt-12 flex items-center gap-4">
      <button
        type="button"
        className={styles.button}
        disabled={waiting || page === 0}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <span>Page {page + 1}</span>
      <button
        type="button"
        className={styles.button}
        disabled={waiting || !hasMore}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
