import { renderStep } from './drawing';

function makeStep(file, current) {
    return { id: crypto.randomUUID(), file, current, past: [], future: [] };
}

export async function importImages(files) {
    const steps = [];
    for (const file of files) {
        const image = await createImageBitmap(file);
        const frame = { x: 0, y: 0, w: image.width, h: image.height };
        image.close();
        steps.push(makeStep(file, { frame, shapes: [], mosaics: [] }));
    }
    return steps;
}

export function editStep(project, id, action, snapshot) {
    const steps = project.steps.map(step => {
        if (step.id !== id) return step;
        const { past, current, future } = step;
        if (action === 'undo') {
            if (!past.length) return step;
            return { ...step, current: past.at(-1), past: past.slice(0, -1), future: [current, ...future] };
        }
        if (action === 'redo') {
            if (!future.length) return step;
            return { ...step, current: future[0], past: [...past, current], future: future.slice(1) };
        }
        return { ...step, current: snapshot, past: [...past.slice(-99), current], future: [] };
    });
    return { ...project, steps };
}

// Only persist the latest editable scene of each step. History stays in memory.
function snapshot(project) {
    const { name, steps, activeId } = project;
    return {
        version: 1, name,
        active: steps.findIndex(step => step.id === activeId),
        steps: steps.map(({ file, current }) => ({ file, ...current })),
    };
}

function restore(data) {
    const steps = data.steps.map(({ file, frame, shapes, mosaics }) =>
        makeStep(file, { frame, shapes, mosaics })
    );
    return { name: data.name, steps, activeId: steps[data.active]?.id ?? steps[0]?.id };
}

let database;
function openDatabase() {
    if (!database) {
        database = new Promise((resolve, reject) => {
            const request = indexedDB.open('tutorial-pro', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('drafts');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    return database;
}

export async function readDraft() {
    const db = await openDatabase();
    const data = await new Promise((resolve, reject) => {
        const request = db.transaction('drafts').objectStore('drafts').get('latest');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    return data ? restore(data) : null;
}

export async function saveDraft(project) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('drafts', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        tx.objectStore('drafts').put(snapshot(project), 'latest');
    });
}

function download(blob, name) {
    const link = document.createElement('a');
    link.download = name.replace(/[\\/:*?"<>|]/g, '_');
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

const number = index => String(index + 1).padStart(3, '0');

export async function saveProject(project) {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const data = snapshot(project);
    data.steps = data.steps.map(({ file, ...scene }, i) => {
        const path = `images/${number(i)}`;
        zip.file(path, file);
        return { ...scene, path };
    });
    zip.file('project.json', JSON.stringify(data), { compression: 'DEFLATE' });
    download(await zip.generateAsync({ type: 'blob' }), `${project.name}.tpro`);
}

function check(condition) {
    if (!condition) throw new Error('工程格式错误或版本不受支持');
}

const validPoint = point => Number.isFinite(point?.x) && Number.isFinite(point.y);
const positive = value => Number.isFinite(value) && value > 0;

function validateScene({ frame, shapes, mosaics }, image) {
    check(frame && [frame.x, frame.y, frame.w, frame.h].every(Number.isInteger));
    check(frame.x >= 0 && frame.y >= 0 && frame.w > 0 && frame.h > 0 &&
        frame.x + frame.w <= image.width && frame.y + frame.h <= image.height);
    check(Array.isArray(shapes) && Array.isArray(mosaics));
    for (const shape of shapes) {
        check(validPoint(shape));
        if (shape.kind !== 'spotlight') check(typeof shape.color === 'string' && /^#[0-9a-f]{6}$/i.test(shape.color));
        if (shape.kind === 'rect' || shape.kind === 'arrow') check(positive(shape.lineWidth));
        switch (shape.kind) {
            case 'rect':
            case 'spotlight':
                check(positive(shape.w) && positive(shape.h));
                break;
            case 'arrow':
                check(Number.isFinite(shape.ex) && Number.isFinite(shape.ey));
                break;
            case 'text':
                check(typeof shape.text === 'string' && positive(shape.fontSize));
                break;
            default:
                check(false);
        }
    }
    for (const brush of mosaics) {
        check(Array.isArray(brush.points) && brush.points.length && brush.points.every(validPoint));
        check(positive(brush.size) && Number.isInteger(brush.strength) && brush.strength >= 5 && brush.strength <= 50);
    }
}

export async function openProject(file) {
    const { default: JSZip } = await import('jszip');
    const archive = await JSZip.loadAsync(file, { checkCRC32: true });
    const manifest = archive.file('project.json');
    check(manifest);
    const data = JSON.parse(await manifest.async('string'));
    check(data.version === 1 && typeof data.name === 'string' && Array.isArray(data.steps));
    for (const step of data.steps) {
        const entry = archive.file(step.path);
        check(entry);
        step.file = await entry.async('blob');
        const image = await createImageBitmap(step.file);
        try {
            validateScene(step, image);
        } finally {
            image.close();
        }
    }
    return restore(data);
}

async function png(step) {
    const canvas = document.createElement('canvas');
    await renderStep(step, canvas);
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            canvas.width = canvas.height = 0;
            if (blob) resolve(blob);
            else reject(new Error('图片尺寸过大，无法生成 PNG'));
        }, 'image/png');
    });
}

export async function exportImages(project, mode, selected, progress) {
    const { name, steps, activeId } = project;
    if (mode === 'current') {
        const index = steps.findIndex(step => step.id === activeId);
        download(await png(steps[index]), `${name}-step${index + 1}.png`);
        return;
    }
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const total = mode === 'all' ? steps.length : selected.length;
    let done = 0;
    for (const [i, step] of steps.entries()) {
        if (mode === 'selected' && !selected.includes(step.id)) continue;
        progress(`正在导出 ${++done} / ${total}`);
        zip.file(`${number(i)}.png`, await png(step));
    }
    download(await zip.generateAsync({ type: 'blob' }), `${name}.zip`);
}
