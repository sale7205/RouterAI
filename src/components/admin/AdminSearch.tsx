"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

/** Client-side navigation: the CSP's `form-action 'none'` blocks native submits. */
export default function AdminSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const [query, setQuery] = useState(initial);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    router.push(q ? `/admin?q=${encodeURIComponent(q)}` : "/admin");
  };

  return (
    <form onSubmit={submit} role="search" className="flex gap-2">
      <label className="relative flex-1">
        <span className="sr-only">Search users by email</span>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by email or user id"
          className="focus-ring w-full rounded-lg border border-line bg-surface-0 py-2 pl-9 pr-3 text-sm outline-none"
        />
      </label>
      <button
        type="submit"
        className="focus-ring rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
      >
        Search
      </button>
    </form>
  );
}
