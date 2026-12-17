import React, { useEffect, useRef, useState } from 'react';
import {
    ChevronDown, Download, FileArchive, FilePlus2, FolderOpen, Image, Layers,
    Pencil, Save, SaveAll, ScanLine,
} from 'lucide-react';

function Menu({ label, icon: Icon, primary, disabled, children }) {
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    useEffect(() => {
        if (!open) return;
        function dismiss(event) {
            if (!root.current.contains(event.target) || event.key === 'Escape') setOpen(false);
        }
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', dismiss);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', dismiss);
        };
    }, [open]);
    return (
        <div className="menu" ref={root}>
            <button className={primary ? 'button primary' : 'button plain'} disabled={disabled}
                onClick={() => setOpen(!open)} aria-expanded={open}>
                {Icon && <Icon size={16} />}{label}<ChevronDown size={14} />
            </button>
            {open && <div className="popup" onClick={() => setOpen(false)}>{children}</div>}
        </div>
    );
}

export default function Header({ project, status, selected, open, save, showModal, exportImages }) {
    return (
        <header>
            <h1><span><ScanLine size={19} /></span>Tutorial Pro</h1>
            <Menu label="工程">
                <button onClick={() => showModal('new')}><FilePlus2 />新建工程</button>
                <button onClick={open}><FolderOpen />打开工程 <small>Ctrl+O</small></button>
                <hr />
                <button onClick={save}><Save />保存工程 <small>Ctrl+S</small></button>
                <button onClick={() => showModal('saveAs')}><SaveAll />另存为 <small>.tpro</small></button>
            </Menu>
            <button className="project-name" title="重命名工程" onClick={() => showModal('rename')}>
                <span className="truncate">{project.name}</span><Pencil size={13} />
            </button>
            <span className={status.includes('失败') ? 'status error' : 'status'}>{status}</span>
            <div className="flex-1" />
            <button className="button save" title="保存工程 (Ctrl+S)" onClick={save}>
                <Save size={16} /><span>保存工程</span>
            </button>
            <Menu label="导出图片" icon={Download} primary disabled={!project.steps.length}>
                <button onClick={() => exportImages('current')}><Image />当前图片 <small>PNG</small></button>
                <button onClick={() => exportImages('selected')} disabled={!selected.length}>
                    <FileArchive />选中步骤 ({selected.length}) <small>ZIP</small>
                </button>
                <button onClick={() => exportImages('all')}>
                    <Layers />全部步骤 ({project.steps.length}) <small>ZIP</small>
                </button>
                <hr />
                <button onClick={save}><Save />导出工程文件 <small>.tpro</small></button>
            </Menu>
        </header>
    );
}
