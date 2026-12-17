import React, { useState } from 'react';
import { X } from 'lucide-react';

export default function ProjectNameModal({ mode, name, confirm, close }) {
    const [value, setValue] = useState(mode === 'new' ? '' : name);
    const title = { new: '新建工程', rename: '重命名工程', saveAs: '工程另存为' }[mode];
    return (
        <div className="backdrop" onKeyDown={e => { if (e.key === 'Escape') close(); }}>
            <form className="dialog" role="dialog" aria-modal="true" aria-label={title}
                onSubmit={e => {
                    e.preventDefault();
                    confirm(value.trim() || '未命名工程');
                }}>
                <div className="flex items-center justify-between mb-5">
                    <h2 className="text-base font-semibold">{title}</h2>
                    <button className="icon-button" type="button" onClick={close} title="关闭"><X size={18} /></button>
                </div>
                <label>工程名称
                    <input autoFocus maxLength={100} value={value} onFocus={e => e.target.select()}
                        placeholder="未命名工程" onChange={e => setValue(e.target.value)} />
                </label>
                <div className="flex gap-2 justify-end mt-6">
                    <button type="button" className="button" onClick={close}>取消</button>
                    <button className="button primary">{mode === 'saveAs' ? '保存 .tpro' : '确定'}</button>
                </div>
            </form>
        </div>
    );
}
