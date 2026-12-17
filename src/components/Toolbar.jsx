import React from 'react';
import {
    ArrowUpRight, Check, Copy, Crop, Eraser, Grid2X2, MousePointer2, Redo2, Scan,
    Square, Trash2, Type, Undo2, X,
} from 'lucide-react';
import { COLORS, TOOLS } from '../constants';

const icons = {
    select: MousePointer2, rect: Square, arrow: ArrowUpRight, text: Type,
    mosaic: Grid2X2, spotlight: Scan, eraser: Eraser, crop: Crop,
};

function Option({ label, value, choices, onChange }) {
    return (
        <label className="option">
            {label}
            <select value={value} onChange={e => onChange(Number(e.target.value))}>
                {choices.map(n => <option key={n} value={n}>{n} px</option>)}
            </select>
        </label>
    );
}

function Properties({ kind, style, change }) {
    if (kind === 'mosaic') {
        return <>
            <Option label="笔刷" value={style.brushSize} choices={[10, 20, 40, 60, 80]}
                onChange={brushSize => change({ brushSize })} />
            <label className="option">强度
                <input type="range" min="5" max="50" value={style.strength}
                    onChange={e => change({ strength: Number(e.target.value) })} />
                {style.strength}
            </label>
        </>;
    }
    if (!['arrow', 'rect', 'text'].includes(kind)) return null;
    return <>
        <div className="palette">
            {COLORS.map(color => (
                <button key={color} aria-label={`颜色 ${color}`} title={color}
                    className="swatch" style={{ backgroundColor: color }}
                    aria-pressed={style.color === color} onClick={() => change({ color })} />
            ))}
            <label className="swatch custom-color" title="自定义颜色">
                <input type="color" aria-label="自定义颜色" value={style.color}
                    onChange={e => change({ color: e.target.value })} />
            </label>
        </div>
        {kind === 'text'
            ? <Option label="字号" value={style.fontSize} choices={[12, 16, 20, 24, 28, 32, 36, 48, 64, 72, 96]}
                onChange={fontSize => change({ fontSize })} />
            : <Option label="线宽" value={style.lineWidth} choices={[1, 2, 3, 4, 6, 8, 12, 16]}
                onChange={lineWidth => change({ lineWidth })} />}
    </>;
}

export default function Toolbar({ tool, choose, style, change, selection, crop, step, history, editor }) {
    return (
        <div className="toolbar" role="toolbar" aria-label="标注工具">
            <div className="tool-group">
                {Object.entries(TOOLS).map(([id, { label, key }]) => {
                    const Icon = icons[id];
                    return (
                        <button key={id} title={`${label} (${key})`} aria-label={label}
                            aria-pressed={id === tool} className="icon-button" onClick={() => choose(id)}>
                            <Icon size={19} />
                        </button>
                    );
                })}
            </div>
            <div className="properties">
                <Properties kind={selection?.kind || tool} style={{ ...style, ...selection }} change={change} />
                {selection && <>
                    <button className="icon-button" title="复制标注 (Ctrl+D)" onClick={() => editor.current.duplicate()}><Copy size={17} /></button>
                    <button className="icon-button danger" title="删除标注 (Delete)" onClick={() => editor.current.remove()}><Trash2 size={17} /></button>
                </>}
                {crop && <>
                    <button className="button primary" onClick={() => editor.current.applyCrop()}><Check size={16} />确认裁切</button>
                    <button className="button" onClick={() => choose('select')}><X size={16} />取消</button>
                </>}
            </div>
            <div className="tool-group history">
                <button className="icon-button" title="撤销 (Ctrl+Z)" disabled={!step?.past.length}
                    onClick={() => history('undo')}><Undo2 size={18} /></button>
                <button className="icon-button" title="重做 (Ctrl+Y)" disabled={!step?.future.length}
                    onClick={() => history('redo')}><Redo2 size={18} /></button>
                <button className="icon-button danger" title="清空当前步骤的标注"
                    disabled={!step?.current.shapes.length && !step?.current.mosaics.length}
                    onClick={() => editor.current.clear()}><Trash2 size={17} /></button>
            </div>
        </div>
    );
}
