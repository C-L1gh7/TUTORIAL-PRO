import React, { useEffect, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { renderStep } from '../drawing';

function Thumbnail({ step, active }) {
    const ref = useRef(null);
    useEffect(() => {
        if (active) ref.current.scrollIntoView({ block: 'nearest' });
    }, [active]);

    useEffect(() => {
        let cancelled = false;
        const canvas = document.createElement('canvas');
        renderStep(step, canvas, 340).then(() => {
            if (cancelled) return;
            const target = ref.current;
            target.width = canvas.width;
            target.height = canvas.height;
            target.getContext('2d').drawImage(canvas, 0, 0);
        }).catch(console.error);
        return () => { cancelled = true; };
    }, [step]);

    return <canvas ref={ref} />;
}

export default function Sidebar({ steps, activeId, activate, selected, setSelected, remove, add }) {
    return (
        <aside>
            <div className="steps-title">
                <h2>教程步骤 <span>{steps.length}</span></h2>
                <button className="icon-button" title="添加图片" onClick={add}><Plus size={18} /></button>
            </div>
            {steps.length > 0 && (
                <label className="check-all">
                    <input type="checkbox" checked={selected.length === steps.length}
                        onChange={e => setSelected(e.target.checked ? steps.map(step => step.id) : [])} />
                    {selected.length ? `已选 ${selected.length} 项` : '全选'}
                </label>
            )}
            <div className="steps-list custom-scrollbar">
                {steps.map((step, i) => (
                    <div key={step.id} className={`step ${activeId === step.id ? 'active' : ''}`}>
                        <button className="thumbnail" onClick={() => activate(step.id)}
                            aria-label={`步骤 ${i + 1}`} aria-current={activeId === step.id}>
                            <Thumbnail step={step} active={activeId === step.id} />
                            <span>{String(i + 1).padStart(2, '0')}</span>
                        </button>
                        <input type="checkbox" checked={selected.includes(step.id)}
                            aria-label={`选中步骤 ${i + 1}`}
                            onChange={e => setSelected(e.target.checked
                                ? [...selected, step.id] : selected.filter(id => id !== step.id))} />
                        <button className="remove-step" title={`删除步骤 ${i + 1}`}
                            onClick={() => remove(step.id)}><X size={14} /></button>
                    </div>
                ))}
            </div>
            <button className="button add-step" onClick={add}><Plus size={16} />添加步骤</button>
        </aside>
    );
}
