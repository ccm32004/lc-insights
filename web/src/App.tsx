/** Top-level page: a title and the topic dashboard. */
import { Dashboard } from "./Dashboard";

export function App() {
  return (
    <main className="page">
      <h1>LeetCode Insights</h1>
      <Dashboard />
    </main>
  );
}
