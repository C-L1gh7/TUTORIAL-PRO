import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FolderOpen, ImagePlus, Images, Loader2, X } from 'lucide-react';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import Toolbar from './components/Toolbar';
import ProjectNameModal from './components/ProjectNameModal';
import { DEFAULT_STYLE, TOOLS } from './constants';
import Editor from './editor';
import { editStep, exportImages, importImages, openProject, readDraft, saveDraft, saveProject } from './project';

const emptyProject = (name = '未命名工程') => ({ name, steps: [], activeId: null });
const hints = {
    select: '拖动标注以移动，拖动控制点调整大小或方向，双击文字编辑',
    rect: '拖动绘制矩形',
    arrow: '从起点拖到箭头指向的位置',
    text: '点击添加文字，Ctrl + Enter 完成编辑',
    mosaic: '拖动涂抹需要遮挡的区域',
    spotlight: '拖动框选高亮区域，可添加多个聚光灯',
    eraser: '点击或拖动，擦除经过的整条标注',
    crop: '拖动选择裁切范围，Enter 确认，Esc 取消',
};

export default function App() {
    const [project, setProject] = useState(null);
    const [selected, setSelected] = useState([]);
    const [tool, setTool] = useState('rect');
    const [style, setStyle] = useState(DEFAULT_STYLE);
    const [selection, setSelection] = useState(null);
    const [crop, setCrop] = useState(null);
    const [modal, setModal] = useState(null);
    const [busy, setBusy] = useState('');
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const host = useRef(null);
    const editor = useRef(null);
    const imagesInput = useRef(null);
    const projectInput = useRef(null);
    const initialLoad = useRef(true);
    const step = project?.steps.find(item => item.id === project.activeId);

    useEffect(() => {
        let cancelled = false;
        readDraft().then(draft => {
            if (cancelled) return;
            setProject(draft || emptyProject());
            setStatus('已自动保存到本机');
        }).catch(() => {
            if (cancelled) return;
            setProject(emptyProject());
            setError('读取本地草稿失败，请使用工程文件保存和打开。');
        });
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        if (!project) return;
        if (initialLoad.current) {
            initialLoad.current = false;
            return;
        }
        let cancelled = false;
        setStatus('正在保存…');
        saveDraft(project).then(() => {
            if (!cancelled) setStatus('已自动保存到本机');
        }).catch(() => {
            if (!cancelled) setStatus('自动保存失败，请下载工程');
        });
        return () => { cancelled = true; };
    }, [project]);

    // Fabric owns its DOM and selection until the active step changes.
    useLayoutEffect(() => {
        setSelection(null);
        setCrop(null);
        if (!step) return;
        const instance = new Editor(host.current, step, {
            onCommit: snapshot => setProject(prev => editStep(prev, step.id, 'edit', snapshot)),
            onTool: setTool, onSelection: setSelection, onCrop: setCrop, onError: setError,
        });
        editor.current = instance;
        return () => {
            instance.dispose();
            editor.current = null;
        };
    }, [step?.id]);

    useLayoutEffect(() => {
        if (!editor.current) return;
        editor.current.load(step.current);
        editor.current.style = style;
        editor.current.choose(tool);
    }, [step, tool, style]);

    function changeStyle(changes) {
        setStyle(prev => ({ ...prev, ...changes }));
        editor.current?.changeStyle(changes);
    }

    function history(action) {
        if (step) setProject(prev => editStep(prev, step.id, action));
    }

    async function run(message, action) {
        if (busy) return;
        setBusy(message);
        setError('');
        try {
            await action();
        } catch (err) {
            console.error(err);
            setError(`${message}失败，请检查文件格式和可用存储空间。${err.message || ''}`);
        } finally {
            setBusy('');
        }
    }

    function replaceProject(next) {
        if (project.steps.length && !window.confirm('这会替换当前的本地草稿。如需保留，请先下载工程文件。确认继续？')) return;
        setProject(next);
        setSelected([]);
        setTool('rect');
    }

    function importFiles(files) {
        if (!files.length || busy || modal) return;
        editor.current?.finishText();
        if (files.length === 1 && /\.tpro$/i.test(files[0].name)) {
            run('打开工程', async () => replaceProject(await openProject(files[0])));
            return;
        }
        run('添加图片', async () => {
            const added = await importImages(files);
            setProject(prev => ({ ...prev, steps: [...prev.steps, ...added], activeId: added.at(-1).id }));
        });
    }

    function removeStep(id) {
        const index = project.steps.findIndex(item => item.id === id);
        if (!window.confirm(`确认删除步骤 ${index + 1} 及其标注？`)) return;
        const steps = project.steps.filter(item => item.id !== id);
        const activeId = id === project.activeId ? (steps[index] || steps.at(-1))?.id : project.activeId;
        setSelected(prev => prev.filter(value => value !== id));
        setProject({ ...project, steps, activeId });
    }

    function save(data = project) {
        run('保存工程', () => saveProject(data));
    }

    function confirmName(name) {
        if (modal === 'new') replaceProject(emptyProject(name));
        else {
            const renamed = { ...project, name };
            if (modal === 'saveAs') save(renamed);
            setProject(renamed);
        }
        setModal(null);
    }

    useEffect(() => {
        if (!project || busy || modal) return;
        function keyDown(event) {
            if (event.isComposing) return;
            const key = event.key.toLowerCase();
            const cmd = event.ctrlKey || event.metaKey;
            const canvas = editor.current;
            if (cmd && key === 's') {
                event.preventDefault();
                canvas?.finishText();
                if (event.shiftKey) setModal('saveAs');
                else save(canvas && canvas.current !== step.current
                    ? editStep(project, step.id, 'edit', canvas.current) : project);
                return;
            }
            if (event.target.tagName === 'TEXTAREA') {
                if (cmd && key === 'enter') {
                    event.preventDefault();
                    canvas?.finishText();
                }
                return;
            }
            if (event.target.matches?.('input[type=text]')) return;
            if (cmd) {
                if (key === 'z') history(event.shiftKey ? 'redo' : 'undo');
                else if (key === 'y') history('redo');
                else if (key === 'd' && selection) canvas.duplicate();
                else if (key === 'o') projectInput.current.click();
                else return;
            } else if (event.altKey) return;
            else if (key === 'escape') {
                canvas?.cancel();
                setTool('select');
            } else if (key === 'enter' && crop) canvas.applyCrop();
            else if ((key === 'delete' || key === 'backspace') && selection) canvas.remove();
            else {
                const id = Object.keys(TOOLS).find(name => TOOLS[name].key.toLowerCase() === key);
                if (!id) return;
                setTool(id);
            }
            event.preventDefault();
        }

        function paste(event) {
            if (event.target.matches?.('textarea,input[type=text]')) return;
            const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
            if (files.length) {
                event.preventDefault();
                importFiles(files);
            }
        }
        window.addEventListener('keydown', keyDown);
        window.addEventListener('paste', paste);
        return () => {
            window.removeEventListener('keydown', keyDown);
            window.removeEventListener('paste', paste);
        };
    });

    if (!project) return null;
    const add = () => imagesInput.current.click();
    const open = () => projectInput.current.click();
    const onInput = event => {
        importFiles(Array.from(event.target.files));
        event.target.value = '';
    };

    return (
        <div className="app" onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); importFiles(Array.from(e.dataTransfer.files)); }}
            onPointerDownCapture={e => {
                if (!host.current?.contains(e.target)) editor.current?.finishText();
            }}>
            <input ref={imagesInput} type="file" hidden multiple accept="image/*" onChange={onInput} />
            <input ref={projectInput} type="file" hidden accept=".tpro" onChange={onInput} />
            <Header project={project} status={status} selected={selected} open={open}
                save={() => save()} showModal={setModal}
                exportImages={mode => run('导出图片', () => exportImages(project, mode, selected, setBusy))} />
            <div className="workspace">
                <Sidebar steps={project.steps} activeId={project.activeId}
                    activate={activeId => setProject(prev => ({ ...prev, activeId }))}
                    selected={selected} setSelected={setSelected} remove={removeStep} add={add} />
                <main>
                    <Toolbar tool={tool} choose={setTool} style={style} change={changeStyle}
                        selection={selection} crop={crop} step={step} history={history} editor={editor} />
                    <section className="stage">
                        {step ? <div key="canvas" className="canvas-host" ref={host} /> : (
                            <div className="empty">
                                <div className="empty-icon"><Images size={38} strokeWidth={1.6} /></div>
                                <h2>添加第一张截图</h2>
                                <p>按 <kbd>Ctrl</kbd> + <kbd>V</kbd> 粘贴截图，或将图片拖到这里</p>
                                <div className="flex gap-3 justify-center flex-wrap">
                                    <button className="button primary" onClick={add}><ImagePlus size={17} />选择图片</button>
                                    <button className="button" onClick={open}><FolderOpen size={17} />打开工程</button>
                                </div>
                            </div>
                        )}
                    </section>
                    {step && <footer>
                        <span>{TOOLS[tool].label}</span>
                        <span className="truncate">{hints[tool]}</span>
                        <span className="ml-auto">{step.current.frame.w} × {step.current.frame.h} px</span>
                    </footer>}
                </main>
            </div>
            {modal && <ProjectNameModal mode={modal} name={project.name} confirm={confirmName} close={() => setModal(null)} />}
            {busy && <div className="backdrop" role="status"><Loader2 className="animate-spin mr-2" size={20} />{busy}…</div>}
            {error && <div className="error-toast" role="alert">
                {error}<button title="关闭提示" onClick={() => setError('')}><X size={16} /></button>
            </div>}
        </div>
    );
}
