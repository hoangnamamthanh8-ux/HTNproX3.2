import React, { useEffect, useRef, useState } from 'react';
import { INOUT_EDGES, INOUT_NODES } from '../../data/consolePresets';
import { InOutNodeDef, MixerChannel } from '../../types/mixer';

interface InOutPatchbayViewProps {
  channels?: MixerChannel[];
  muteGroups: boolean[];
  onToggleMuteGroup: (idx: number) => void;
  onAllMuteToggle: () => void;
  onClearSolo: () => void;
  onSelectChannel?: (chId: number) => void;
}

interface WirePath {
  d: string;
  label?: string;
  lx: number;
  ly: number;
  isSc: boolean;
  isHl: boolean;
}

export const InOutPatchbayView: React.FC<InOutPatchbayViewProps> = ({
  channels = [],
  muteGroups,
  onToggleMuteGroup,
  onAllMuteToggle,
  onClearSolo,
  onSelectChannel,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [activeInputs, setActiveInputs] = useState<Set<string>>(
    () => new Set([...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r']),
  );
  const [activeOutputs, setActiveOutputs] = useState<Set<string>>(
    () => new Set(['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16']),
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>('r18');
  const [wires, setWires] = useState<WirePath[]>([]);

  const computeWires = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const base = wrap.getBoundingClientRect();
    if (base.width < 20 || base.height < 20) return;

    const next: WirePath[] = [];
    INOUT_EDGES.forEach(([fromId, toId, label, isSc]) => {
      if (fromId.startsWith('in-') || fromId.startsWith('pb-')) {
        if (!activeInputs.has(fromId)) return;
      }
      if (toId.startsWith('out-') && !activeOutputs.has(toId)) return;

      const elA = nodeRefs.current.get(fromId);
      const elB = nodeRefs.current.get(toId);
      if (!elA || !elB) return;

      const rA = elA.getBoundingClientRect();
      const rB = elB.getBoundingClientRect();
      const x1 = rA.right - base.left;
      const y1 = rA.top + rA.height / 2 - base.top;
      const x2 = rB.left - base.left;
      const y2 = rB.top + rB.height / 2 - base.top;
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.48);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const isHl = fromId === selectedNodeId || toId === selectedNodeId;
      next.push({
        d,
        label,
        lx: (x1 + x2) / 2,
        ly: (y1 + y2) / 2 - 4,
        isSc: Boolean(isSc),
        isHl,
      });
    });
    setWires(next);
  };

  useEffect(() => {
    computeWires();
    const wrap = wrapRef.current;
    if (!wrap) return;
    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        computeWires();
      });
    });
    ro.observe(wrap);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, [activeInputs, activeOutputs, selectedNodeId]);

  const regNode = (id: string) => (el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  };

  const renderIoButton = (node: InOutNodeDef, kind: 'in' | 'out') => {
    const isActive = kind === 'in' ? activeInputs.has(node.id) : activeOutputs.has(node.id);
    const isSelected = selectedNodeId === node.id;
    return (
      <button
        key={node.id}
        ref={regNode(node.id)}
        type="button"
        onClick={() => {
          setSelectedNodeId(node.id);
          if (kind === 'in') {
            setActiveInputs((prev) => {
              const next = new Set(prev);
              if (next.has(node.id)) next.delete(node.id);
              else next.add(node.id);
              return next;
            });
          } else {
            setActiveOutputs((prev) => {
              const next = new Set(prev);
              if (next.has(node.id)) next.delete(node.id);
              else next.add(node.id);
              return next;
            });
          }
        }}
        className={`inout-node ${kind === 'in' ? 'inout-node-in' : 'inout-node-out'} ${isActive ? 'is-active' : 'is-dim'} ${isSelected ? 'is-selected' : ''}`}
      >
        <span>{node.label}</span>
      </button>
    );
  };

  const resolveStageChannel = (nodeId: string): MixerChannel | undefined => {
    if (nodeId === 'r21') return channels.find((c) => c.id === 11);
    const m = /^r(\d+)$/.exec(nodeId);
    if (!m) return undefined;
    const num = Number(m[1]);
    if (num >= 1 && num <= 15) return channels.find((c) => c.id === num);
    return undefined;
  };

  const renderRackNode = (node: InOutNodeDef, absPos = false) => {
    if (node.spacer) {
      return <div key={node.id} className="h-1.5" />;
    }
    const isSelected = selectedNodeId === node.id;
    const liveCh = resolveStageChannel(node.id);
    const isMuted = Boolean(liveCh?.mute);
    const displayName = liveCh ? `${liveCh.code} ${liveCh.name}` : node.name;
    return (
      <button
        key={node.id}
        ref={regNode(node.id)}
        type="button"
        onClick={() => {
          setSelectedNodeId(node.id);
          if (liveCh && onSelectChannel) onSelectChannel(liveCh.id);
        }}
        style={absPos && node.topPct ? { position: 'absolute', left: 0, right: 0, top: `${node.topPct}%` } : undefined}
        className={`inout-node inout-node-rack ${node.st ? 'is-stage-tall' : ''} ${isSelected ? 'is-selected' : ''} ${
          isMuted ? '!border-rose-500/70 !text-rose-300 opacity-75' : ''
        }`}
      >
        <span className="inout-rack-prefix">{node.rack}</span>
        <span className="truncate">{displayName}</span>
        {isMuted && <span className="ml-auto text-[6px] font-extrabold text-rose-400">M</span>}
        {!isMuted && node.st && <span className="inout-st-tag">ST</span>}
      </button>
    );
  };

  const allNodes = [
    ...INOUT_NODES.inputs,
    ...INOUT_NODES.stage1,
    ...INOUT_NODES.stage2,
    ...INOUT_NODES.stage3,
    ...INOUT_NODES.stage4,
    ...INOUT_NODES.outputs,
  ];
  const nodeLabelById = (id: string): string => {
    const found = allNodes.find((n) => n.id === id);
    const liveCh = resolveStageChannel(id);
    if (liveCh) return `${liveCh.code} (${liveCh.name})`;
    return found?.label || found?.name || id;
  };
  const incomingLinks = INOUT_EDGES.filter(([, toId]) => toId === selectedNodeId).map(
    ([fromId, , lbl]) => `${nodeLabelById(fromId)}${lbl ? ` [${lbl}]` : ''}`,
  );
  const outgoingLinks = INOUT_EDGES.filter(([fromId]) => fromId === selectedNodeId).map(
    ([, toId, lbl]) => `${nodeLabelById(toId)}${lbl ? ` [${lbl}]` : ''}`,
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      {/* Top Bar: Mute Groups + Quick Reset */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1">
          <span className="text-[8.5px] font-extrabold text-amber-300 uppercase mr-1">
            MUTE GROUPS:
          </span>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onToggleMuteGroup(idx)}
              aria-pressed={muteGroups[idx]}
              className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${muteGroups[idx] ? 'active-red' : ''}`}
            >
              M{idx + 1}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAllMuteToggle}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-rose-300"
          >
            ALL MUTE
          </button>
          <button
            type="button"
            onClick={onClearSolo}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300"
          >
            CLR SOLO
          </button>
        </div>
      </div>

      {/* 6-Stage Interactive SVG Patchbay Matrix */}
      <div ref={wrapRef} className="inout-matrix-wrap">
        <svg
          data-testid="inout-patchbay-svg"
          className="absolute inset-0 w-full h-full pointer-events-none z-[1]"
        >
          {wires.map((w, idx) => (
            <g key={idx}>
              <path
                d={w.d}
                fill="none"
                stroke={
                  w.isSc
                    ? '#38bdf8'
                    : w.isHl
                      ? '#facc15'
                      : 'rgba(245, 158, 11, 0.58)'
                }
                strokeWidth={w.isHl ? 2.1 : 1.25}
                strokeDasharray={w.isSc ? '4 3' : undefined}
              />
              {w.label && (
                <g>
                  <rect
                    x={w.lx - (w.label.length * 4 + 6) / 2}
                    y={w.ly - 7.5}
                    width={w.label.length * 4 + 6}
                    height={9.5}
                    rx={2}
                    fill="#05070b"
                    stroke={w.isSc ? '#0284c7' : '#334155'}
                    strokeWidth={0.6}
                  />
                  <text
                    x={w.lx}
                    y={w.ly - 0.5}
                    fill={w.isSc ? '#7dd3fc' : '#fde047'}
                    fontSize="6.5"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {w.label}
                  </text>
                </g>
              )}
            </g>
          ))}
        </svg>

        <div className="inout-cols-grid">
          <div className="inout-col">
            <div className="inout-col-hdr">Inputs</div>
            <div className="inout-list">{INOUT_NODES.inputs.map((n) => renderIoButton(n, 'in'))}</div>
          </div>
          <div className="inout-col">
            <div className="inout-col-hdr">Stage 1: Channels</div>
            <div className="inout-list">{INOUT_NODES.stage1.map((n) => renderRackNode(n))}</div>
          </div>
          <div className="inout-col">
            <div className="inout-col-hdr">Stage 2: Subgroups</div>
            <div className="relative flex-1">{INOUT_NODES.stage2.map((n) => renderRackNode(n, true))}</div>
          </div>
          <div className="inout-col">
            <div className="inout-col-hdr">Stage 3: Mix / Aux</div>
            <div className="relative flex-1">{INOUT_NODES.stage3.map((n) => renderRackNode(n, true))}</div>
          </div>
          <div className="inout-col">
            <div className="inout-col-hdr">Stage 4: Main / IEM</div>
            <div className="relative flex-1">{INOUT_NODES.stage4.map((n) => renderRackNode(n, true))}</div>
          </div>
          <div className="inout-col">
            <div className="inout-col-hdr">Outputs</div>
            <div className="inout-list">{INOUT_NODES.outputs.map((n) => renderIoButton(n, 'out'))}</div>
          </div>
        </div>
      </div>

      {/* Signal Route Inspector Bar */}
      <div className="bg-[#080c14] border border-slate-800 rounded px-2 py-1 flex flex-wrap items-center justify-between gap-2 text-[7.5px] font-mono-tech shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-extrabold">
            ROUTE: {nodeLabelById(selectedNodeId)}
          </span>
          <span className="text-sky-300 truncate">
            IN: {incomingLinks.length > 0 ? incomingLinks.slice(0, 4).join(', ') + (incomingLinks.length > 4 ? ` (+${incomingLinks.length - 4})` : '') : 'Direct'}
          </span>
        </div>
        <div className="text-emerald-300 truncate">
          OUT: {outgoingLinks.length > 0 ? outgoingLinks.slice(0, 4).join(', ') + (outgoingLinks.length > 4 ? ` (+${outgoingLinks.length - 4})` : '') : 'Hardware Out'}
        </div>
      </div>
    </div>
  );
};
