import { useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Today } from "./pages/Today";
import { Calendar } from "./pages/Calendar";
import { Plan } from "./pages/Plan";
import { Progress } from "./pages/Progress";
import { Sources } from "./pages/Sources";

const PAGES = { today: "Today", calendar: "Calendar", plan: "Plan", progress: "Progress", sources: "Sources" } as const;
type PageKey = keyof typeof PAGES;

function current(): PageKey {
  const key = window.location.hash.replace("#/", "");
  return key in PAGES ? (key as PageKey) : "today";
}

export function App() {
  const [page, setPage] = useState<PageKey>(current);
  useEffect(() => {
    const change = () => setPage(current());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return (
    <div className={page === "calendar" ? "page wide" : "page"}>
      <header className="top">
        <div className="brand">Resilio+</div>
        <nav>
          {(Object.keys(PAGES) as PageKey[]).map((key) => (
            <a key={key} href={`#/${key}`} className={key === page ? "on" : ""} aria-current={key === page ? "page" : undefined}>{PAGES[key]}</a>
          ))}
        </nav>
      </header>
      <ErrorBoundary key={page}>
        {page === "today" && <Today />}
        {page === "calendar" && <Calendar />}
        {page === "plan" && <Plan />}
        {page === "progress" && <Progress />}
        {page === "sources" && <Sources />}
      </ErrorBoundary>
    </div>
  );
}
