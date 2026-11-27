import { useState } from 'react';
import { Layers, Plus, Search, Sparkles, X } from 'lucide-react';
import { BlockDefinition, BlockType, CategoryMeta, PipelineTemplate } from '../types';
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

  const query = search.trim().toLowerCase();
  const filteredBlocks = blocks.filter(
    (b) =>
      b.title.toLowerCase().includes(query) ||
      b.shortDescription.toLowerCase().includes(query) ||
      b.category.toLowerCase().includes(query)
  );

  return (
    <aside className={`palette-drawer ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="tab-bar" style={{ alignItems: 'center' }}>
        <button
          type="button"
          className={`tab-btn ${tab === 'blocks' ? 'active' : ''}`}
          onClick={() => setTab('blocks')}
        >
          <Layers size={13} /> Blocks
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'templates' ? 'active' : ''}`}
          onClick={() => setTab('templates')}
        >
          <Sparkles size={13} /> Templates
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          title="Close Drawer"
          style={{ padding: '5px 7px' }}
        >
          <X size={14} />
        </button>
      </div>

      {tab === 'blocks' ? (
        <>
          <div style={{ padding: '10px 12px 6px', borderBottom: '1px solid var(--border)' }}>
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
                className="text-input w-full"
                style={{ paddingLeft: 28 }}
                placeholder="Search blocks (git, test, docker)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              Drag any block onto the canvas, or click + to add.
            </div>
          </div>

          <div className="panel-scroll">
            {categories.map((cat) => {
              const catBlocks = filteredBlocks.filter((b) => b.category === cat.id);
              if (catBlocks.length === 0) return null;

              return (
                <div key={cat.id} className="category-group">
                  <div className="category-title">{cat.label}</div>
                  {catBlocks.map((block) => (
                    <div
                      key={block.type}
                      className="palette-card"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/jdd-block', block.type);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                    >
                      <div className="palette-icon" style={{ background: block.color }}>
                        <BlockIcon name={block.icon} size={14} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="palette-title">{block.title}</div>
                        <div className="palette-desc">{block.shortDescription}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title={`Add ${block.title}`}
                        onClick={() => onQuickAddBlock(block.type)}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="panel-scroll">
          <div className="tip-box">
            Pick a starter template below to load a complete drag-and-drop Jenkins pipeline in one
            click!
          </div>
          {templates.map((tpl) => (
            <div key={tpl.id} className="template-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                }}
              >
                <span className="badge badge-blue">{tpl.badge}</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {tpl.difficulty} · {tpl.estimatedTime}
                </span>
              </div>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{tpl.name}</div>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.4,
                  marginBottom: 9,
                }}
              >
                {tpl.description}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm w-full"
                style={{ justifyContent: 'center' }}
                onClick={() => onLoadTemplate(tpl)}
              >
                Use This Template
              </button>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
