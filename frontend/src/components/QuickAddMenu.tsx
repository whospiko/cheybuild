import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { BlockDefinition, BlockType } from '../types';
import { BlockIcon } from './BlockIcon';

interface QuickAddMenuProps {
  x: number;
  y: number;
  title: string;
  blocks: BlockDefinition[];
  onSelect: (type: BlockType) => void;
  onClose: () => void;
}

export function QuickAddMenu({ x, y, title, blocks, onSelect, onClose }: QuickAddMenuProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const filtered = blocks.filter(
    (b) =>
      b.title.toLowerCase().includes(q) ||
      b.shortDescription.toLowerCase().includes(q) ||
      b.category.toLowerCase().includes(q)
  );

  // Clamp inside viewport so popover never clips off-screen
  const left = Math.min(Math.max(12, x), window.innerWidth - 310);
  const top = Math.min(Math.max(60, y), window.innerHeight - 360);

  return (
    <div className="quick-add-backdrop" onClick={onClose}>
      <div
        className="quick-add-popover"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="quick-add-header">
          <span>{title}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={13} />
          </button>
        </div>

        <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              ref={inputRef}
              className="text-input w-full"
              style={{ paddingLeft: 28 }}
              placeholder="Type block name (git, test, docker)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filtered[0]) {
                  onSelect(filtered[0].type);
                }
              }}
            />
          </div>
        </div>

        <div className="quick-add-list">
          {filtered.length === 0 ? (
            <div style={{ padding: 14, color: 'var(--text-muted)', textAlign: 'center' }}>
              No matching blocks
            </div>
          ) : (
            filtered.map((b) => (
              <button
                key={b.type}
                type="button"
                className="quick-add-item"
                onClick={() => onSelect(b.type)}
              >
                <div className="palette-icon" style={{ background: b.color, width: 26, height: 26 }}>
                  <BlockIcon name={b.icon} size={13} />
                </div>
                <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)' }}>
                    {b.title}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {b.shortDescription}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
