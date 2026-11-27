import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Layers, Plus, Search, Sparkles, X } from 'lucide-react';
import { BlockCategory, BlockDefinition, BlockType, CategoryMeta, PipelineTemplate } from '../types';
import { BlockIcon } from './BlockIcon';

interface BlockPaletteProps {
  open: boolean;
  categories: CategoryMeta[];
  blocks: BlockDefinition[];
  templates: PipelineTemplate[];
  onQuickAddBlock: (type: BlockType) => void;
  onLoadTemplate: (template: PipelineTemplate) => void;
  onClose: () => void;
}

const SHORT_CATEGORY_LABEL: Record<BlockCategory, string> = {
  trigger: 'Triggers',
  source: 'Git',
  build: 'Build',
  test: 'Test',
  deploy: 'Deploy',
  notify: 'Notify',
  control: 'Control',
};

export function BlockPalette({
  open,
  categories,
  blocks,
  templates,
  onQuickAddBlock,
  onLoadTemplate,
  onClose,
}: BlockPaletteProps) {
  const [tab, setTab] = useState<'blocks' | 'templates'>('blocks');
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<BlockCategory | 'all'>('all');
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => searchRef.current?.focus(), 80);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const query = search.trim().toLowerCase();
  const filteredBlocks = blocks.filter((b) => {
    const matchesCat = activeCategory === 'all' || b.category === activeCategory;
    if (!matchesCat) return false;
    if (!query) return true;
    return (
      b.title.toLowerCase().includes(query) ||
      b.shortDescription.toLowerCase().includes(query) ||
      b.category.toLowerCase().includes(query)
    );
  });

  return (
    <aside className={`palette-drawer ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="drawer-top-header">
        <div>
          <div className="drawer-title">Add to Pipeline</div>
          <div className="drawer-subtitle">Drag onto canvas or click any block to append</div>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close Blocks Drawer"
        >
          <X size={16} />
        </button>
      </div>

      <div className="tab-bar">
        <button
          type="button"
          className={`tab-btn ${tab === 'blocks' ? 'active' : ''}`}
          onClick={() => setTab('blocks')}
        >
          <Layers size={14} /> Pipeline Blocks ({blocks.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'templates' ? 'active' : ''}`}
          onClick={() => setTab('templates')}
        >
          <Sparkles size={14} /> Starter Templates ({templates.length})
        </button>
      </div>

      {tab === 'blocks' ? (
        <>
          <div className="palette-controls">
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                ref={searchRef}
                className="text-input w-full input-lg"
                style={{ paddingLeft: 34 }}
                placeholder="Search blocks (git, test, docker, notify)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="category-chips">
              <button
                type="button"
                className={`cat-chip ${activeCategory === 'all' ? 'active' : ''}`}
                onClick={() => setActiveCategory('all')}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`cat-chip ${activeCategory === cat.id ? 'active' : ''}`}
                  onClick={() => setActiveCategory(cat.id)}
                >
                  {SHORT_CATEGORY_LABEL[cat.id] ?? cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-scroll panel-scroll-spacious">
            {filteredBlocks.length === 0 ? (
              <div className="empty-state-box">
                No blocks matched &ldquo;{search}&rdquo;. Try clearing the search or choosing All.
              </div>
            ) : (
              <div className="palette-grid">
                {filteredBlocks.map((block) => (
                  <div
                    key={block.type}
                    className="palette-card-lg"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/jdd-block', block.type);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={() => onQuickAddBlock(block.type)}
                    title={`Click to add "${block.title}" or drag onto canvas`}
                  >
                    <div className="palette-card-lg-top">
                      <div
                        className="palette-icon"
                        style={{ background: block.color, width: 34, height: 34 }}
                      >
                        <BlockIcon name={block.icon} size={17} />
                      </div>
                      <span className="palette-add-badge">
                        <Plus size={12} /> Add
                      </span>
                    </div>
                    <div className="palette-title-lg">{block.title}</div>
                    <div className="palette-desc-lg">{block.shortDescription}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="panel-scroll panel-scroll-spacious">
          <div className="tip-box">
            Pick a ready-made CI/CD workflow below to load all stages and connections in one click.
          </div>
          <div className="template-list">
            {templates.map((tpl) => (
              <div key={tpl.id} className="template-card-lg">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span className="badge badge-blue">{tpl.badge}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {tpl.difficulty} · {tpl.estimatedTime}
                  </span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{tpl.name}</div>
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                    marginBottom: 10,
                  }}
                >
                  {tpl.description}
                </div>

                <div className="template-flow-preview">
                  {tpl.graph.nodes.map((node, idx) => (
                    <span key={node.id} className="template-step-chip">
                      {node.label}
                      {idx < tpl.graph.nodes.length - 1 && (
                        <ArrowRight size={10} style={{ opacity: 0.6 }} />
                      )}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-lg w-full"
                  style={{ justifyContent: 'center', marginTop: 10 }}
                  onClick={() => onLoadTemplate(tpl)}
                >
                  Use This Template
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
