import { claudeHref, loadClaudeUrl } from '../../lib/claudeLink';

/** Посилання в Claude Project «Їжа». Відкривається в новій вкладці / в апці Claude. */
export function ClaudeButton({ big, label = 'Claude ↗' }: { big?: boolean; label?: string }) {
  return (
    <a
      className={`btn ${big ? 'primary top8' : 'small-btn'} claude-btn`}
      href={claudeHref()}
      target="_blank"
      rel="noopener"
      onClick={(e) => e.stopPropagation()}
      title={loadClaudeUrl() ? 'Відкрити Claude Project «Їжа»' : 'Задай посилання на проджект у Налаштуваннях'}
    >
      {label}
    </a>
  );
}
