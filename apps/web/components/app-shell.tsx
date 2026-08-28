'use client';

import { useState } from 'react';
import { usePortfolio } from '../lib/portfolio';
import { Chat } from './chat';
import { Sidebar } from './sidebar';
import { UploadDialog } from './upload-dialog';

/**
 * Two-pane shell: portfolio rail on the left, chat on the right. The rail
 * collapses into a drawer below `lg`. Portfolio state lives here so an upload or
 * a demo seed refreshes the rail without a reload.
 */
export function AppShell() {
  const { portfolio, loading, refresh } = usePortfolio();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const hasPortfolio = portfolio.holdings.length > 0;

  const sidebar = (onClose?: () => void) => (
    <Sidebar
      portfolio={portfolio}
      loading={loading}
      onUploadClick={() => {
        onClose?.();
        setUploadOpen(true);
      }}
      onDemoLoaded={() => void refresh()}
      onClose={onClose}
    />
  );

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-72 shrink-0 border-r border-line lg:block xl:w-80">
        {sidebar()}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="animate-rise absolute inset-y-0 left-0 w-[19rem] max-w-[85vw] border-r border-line shadow-2xl shadow-black/50">
            {sidebar(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <Chat
          hasPortfolio={hasPortfolio}
          onMenuClick={() => setDrawerOpen(true)}
          onUploadClick={() => setUploadOpen(true)}
        />
      </main>

      <UploadDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onParsed={() => void refresh()}
      />
    </div>
  );
}
