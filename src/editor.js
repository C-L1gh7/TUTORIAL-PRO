import { Canvas, Point } from 'fabric';
import { boxBetween, brushPath, createObject, paintBackground, paintMask, readShape } from './drawing';

const clamp = (value, max) => Math.max(0, Math.min(value, max));
const isEmptyText = object => object.kind === 'text' && !object.text.trim();

class AnnotationCanvas extends Canvas {
    searchPossibleTargets(objects, point) {
        const match = super.searchPossibleTargets(objects, point);
        if (match.target?.kind !== 'rect' || objects.length < 2) return match;

        // A later, unfilled box should not block arrows or text inside it.
        const content = objects.filter(item => item.kind === 'arrow' || item.kind === 'text');
        const inner = super.searchPossibleTargets(content, point);
        return inner.target ? inner : match;
    }
}

export default class Editor {
    constructor(host, step, callbacks) {
        this.host = host;
        this.callbacks = callbacks;
        this.cache = new Map();
        const element = document.createElement('canvas');
        host.appendChild(element);
        this.canvas = new AnnotationCanvas(element, {
            selection: false, selectionKey: null, preserveObjectStacking: true,
            uniformScaling: false, targetFindTolerance: 5, enablePointerEvents: true,
        });
        this.canvas.on({
            'mouse:down': event => this.start(event),
            'mouse:move': event => this.move(event),
            'mouse:up': event => this.end(event),
            'before:render': ({ ctx }) => this.background(ctx),
            'after:render': ({ ctx }) => this.preview(ctx),
            'selection:created': () => this.selectionChanged(),
            'selection:updated': () => this.selectionChanged(),
            'selection:cleared': () => callbacks.onSelection(null),
            'object:modified': () => this.commit(),
            'text:editing:exited': ({ target }) => {
                // Fabric still needs target.canvas to emit object:modified after this event.
                if (isEmptyText(target)) queueMicrotask(() => this.canvas.remove(target));
                this.canvas.requestRenderAll();
            },
        });
        this.load(step.current);
        this.observer = new ResizeObserver(() => this.fit());
        this.observer.observe(host);
        createImageBitmap(step.file).then(image => {
            if (this.canvas.disposed) return image.close();
            this.image = image;
            this.canvas.requestRenderAll();
        }).catch(() => callbacks.onError('无法读取这张图片'));
    }

    dispose() {
        this.observer.disconnect();
        const element = this.canvas.lowerCanvasEl;
        this.canvas.off();
        this.canvas.dispose();
        element.remove();
        this.image?.close();
        this.image = null;
    }

    fit() {
        const { w, h } = this.current.frame;
        const zoom = Math.min(1, this.host.clientWidth / w, this.host.clientHeight / h);
        if (zoom <= 0) return;
        this.canvas.setDimensions({ width: Math.ceil(w * zoom), height: Math.ceil(h * zoom) });
        this.canvas.setZoom(zoom);
        this.canvas.getObjects().forEach(object => object.setCoords());
    }

    load(snapshot) {
        if (snapshot === this.current) return;
        this.current = snapshot;
        this.drag = null;
        this.setCrop(null);
        this.canvas.discardActiveObject();
        this.canvas.remove(...this.canvas.getObjects());
        this.mosaics = snapshot.mosaics;
        for (const shape of snapshot.shapes) this.add(createObject(shape));
        this.fit();
    }

    add(object) {
        // Spotlights sit behind foreground annotations, including for hit testing.
        if (object.kind === 'spotlight') this.canvas.insertAt(0, object);
        else this.canvas.add(object);
    }

    commit() {
        const shapes = this.canvas.getObjects().filter(object => !isEmptyText(object)).map(readShape);
        this.current = { frame: this.current.frame, shapes, mosaics: this.mosaics };
        this.callbacks.onCommit(this.current);
        this.canvas.requestRenderAll();
    }

    selectionChanged() {
        const active = this.canvas.getActiveObject();
        this.callbacks.onSelection(active ? readShape(active) : null);
    }

    finishText() {
        const active = this.canvas.getActiveObject();
        if (active?.isEditing) active.exitEditing();
    }

    choose(tool) {
        if (this.tool === tool) return;
        this.cancel();
        this.tool = tool;
        this.canvas.skipTargetFind = tool !== 'select';
        this.canvas.defaultCursor = tool === 'select' ? 'default' : 'crosshair';
        this.canvas.setCursor(this.canvas.defaultCursor);
    }

    cancel() {
        this.finishText();
        if (this.drag?.changed) this.commit();
        this.drag = null;
        this.setCrop(null);
        this.canvas.discardActiveObject();
        this.canvas.requestRenderAll();
    }

    changeStyle(changes) {
        const object = this.canvas.getActiveObject();
        if (!object || object.kind === 'spotlight') return;
        if (changes.color) {
            if (object.kind === 'text') object.set({ fill: changes.color, cursorColor: changes.color });
            else object.set('stroke', changes.color);
        }
        if (changes.fontSize && object.kind === 'text') object.set('fontSize', changes.fontSize);
        if (changes.lineWidth && object.kind !== 'text') object.set('strokeWidth', changes.lineWidth);
        object.setCoords();
        this.selectionChanged();
        this.commit();
    }

    remove() {
        const object = this.canvas.getActiveObject();
        if (!object) return;
        this.canvas.remove(object);
        this.commit();
    }

    duplicate() {
        const object = this.canvas.getActiveObject();
        if (!object) return;
        const copy = createObject(readShape(object));
        const distance = 14 / this.canvas.getZoom();
        copy.set({ left: copy.left + distance, top: copy.top + distance });
        this.add(copy);
        this.canvas.setActiveObject(copy);
        this.commit();
    }

    clear() {
        this.cancel();
        this.canvas.remove(...this.canvas.getObjects());
        this.mosaics = [];
        this.commit();
    }

    background(ctx) {
        if (!this.image) return;
        const spots = this.canvas.getObjects().filter(o => o.kind === 'spotlight').map(readShape);
        let mosaics = this.mosaics;
        if (this.drag?.shape?.kind === 'spotlight') spots.push(this.drag.shape);
        if (this.drag?.brush) mosaics = [...mosaics, this.drag.brush];
        ctx.save();
        ctx.transform(...this.canvas.viewportTransform);
        paintBackground(ctx, this.image, this.current.frame, mosaics, spots, this.cache);
        ctx.restore();
    }

    preview(ctx) {
        const shape = this.drag?.shape;
        if (!shape && !this.crop) return;
        ctx.save();
        ctx.transform(...this.canvas.viewportTransform);
        if (this.tool === 'crop') {
            paintMask(ctx, this.current.frame, shape || this.crop, this.canvas.getZoom());
        } else if (shape?.kind !== 'spotlight') {
            createObject(shape).render(ctx);
        }
        ctx.restore();
    }

    position(point) {
        const { w, h } = this.current.frame;
        return new Point(clamp(point.x, w), clamp(point.y, h));
    }

    start({ e, scenePoint }) {
        if (!this.image || this.tool === 'select' || e.button !== 0) return;
        const point = this.position(scenePoint);
        const { color, fontSize, brushSize, strength } = this.style;
        if (this.tool === 'text') {
            const text = createObject({ kind: 'text', ...point, color, fontSize, text: '' });
            this.choose('select');
            this.callbacks.onTool('select');
            this.add(text);
            this.canvas.setActiveObject(text);
            text.enterEditing();
            return;
        }
        this.setCrop(null);
        this.drag = { start: point };
        if (this.tool === 'mosaic') {
            this.drag.brush = { points: [point], size: brushSize, strength };
        }
        if (this.tool === 'eraser') this.erase(point);
        this.canvas.requestRenderAll();
    }

    move({ scenePoint }) {
        if (!this.drag) return;
        const point = this.position(scenePoint);
        const { start, brush } = this.drag;
        const { color, lineWidth } = this.style;
        if (brush) {
            if (brush.points.at(-1).distanceFrom(point) > 0.5) brush.points.push(point);
        } else if (this.tool === 'eraser') {
            this.erase(point);
        } else if (this.tool === 'arrow') {
            this.drag.shape = { kind: 'arrow', x: start.x, y: start.y, ex: point.x, ey: point.y, color, lineWidth };
        } else {
            this.drag.shape = { kind: this.tool, ...boxBetween(start, point) };
            if (this.tool === 'rect') Object.assign(this.drag.shape, { color, lineWidth });
        }
        this.canvas.requestRenderAll();
    }

    end(event) {
        if (!this.drag) return;
        this.move(event);
        const { shape, brush, changed, start } = this.drag;
        this.drag = null;
        this.canvas.requestRenderAll();
        if (brush) {
            this.mosaics = [...this.mosaics, brush];
            this.commit();
        } else if (this.tool === 'eraser') {
            if (changed) this.commit();
        } else if (this.tool === 'crop') {
            const box = { x: Math.round(shape.x), y: Math.round(shape.y),
                w: Math.round(shape.x + shape.w) - Math.round(shape.x),
                h: Math.round(shape.y + shape.h) - Math.round(shape.y) };
            if (box.w && box.h) this.setCrop(box);
        } else {
            const valid = shape.kind === 'arrow'
                ? start.distanceFrom(this.position(event.scenePoint)) >= 2
                : shape.w >= 2 && shape.h >= 2;
            if (!valid) return;
            this.add(createObject(shape));
            this.commit();
        }
    }

    erase(point) {
        const previous = this.drag.last;
        if (previous?.eq(point)) return;
        this.drag.last = point;
        // Sample across fast pointer movements so narrow strokes aren't skipped.
        const count = previous ? Math.ceil(previous.distanceFrom(point) * this.canvas.getZoom() / 4) : 1;
        for (let i = 1; i <= count; i++) {
            const sample = previous ? previous.lerp(point, i / count) : point;
            const { target } = this.canvas.searchPossibleTargets(this.canvas.getObjects(), sample);
            if (target && target.kind !== 'spotlight') {
                this.canvas.remove(target);
                this.drag.changed = true;
                continue;
            }
            const ctx = this.canvas.getContext();
            ctx.save();
            ctx.resetTransform();
            ctx.lineCap = ctx.lineJoin = 'round';
            const index = this.mosaics.findLastIndex(brush => {
                ctx.lineWidth = brush.size;
                return ctx.isPointInStroke(brushPath(brush.points), sample.x, sample.y);
            });
            ctx.restore();
            if (index >= 0) {
                this.mosaics = this.mosaics.filter((_, i) => i !== index);
                this.drag.changed = true;
            } else if (target) {
                this.canvas.remove(target);
                this.drag.changed = true;
            }
        }
    }

    setCrop(box) {
        this.crop = box;
        this.callbacks.onCrop(box);
    }

    applyCrop() {
        if (!this.crop) return;
        const { x, y, w, h } = this.crop;
        const frame = this.current.frame;
        const shapes = [];
        for (const object of this.canvas.getObjects()) {
            const bounds = object.getBoundingRect();
            if (bounds.left >= x + w || bounds.top >= y + h ||
                bounds.left + bounds.width <= x || bounds.top + bounds.height <= y) continue;
            object.set({ left: object.left - x, top: object.top - y });
            shapes.push(readShape(object));
        }
        const mosaics = this.mosaics.map(brush => ({
            ...brush, points: brush.points.map(p => ({ x: p.x - x, y: p.y - y })),
        }));
        this.load({ frame: { x: frame.x + x, y: frame.y + y, w, h }, shapes, mosaics });
        this.callbacks.onCommit(this.current);
        this.callbacks.onTool('select');
    }
}
