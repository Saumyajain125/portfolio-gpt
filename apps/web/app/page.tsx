import { Chat } from '../components/chat';
import { Upload } from '../components/upload';

export default function Home() {
  return (
    <main className="mx-auto flex h-dvh max-w-3xl flex-col">
      <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">PortfolioGPT</h1>
          <p className="text-xs text-zinc-400">
            Analysis only — never investment advice. Numbers are computed, not
            generated.
          </p>
        </div>
      </header>
      <Upload />
      <Chat />
      <footer className="border-t border-zinc-800 px-4 py-2 text-center text-xs text-zinc-500">
        PortfolioGPT is an analysis tool, not an investment adviser.
      </footer>
    </main>
  );
}
