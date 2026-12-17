import { IText, Point, Polyline, Rect, controlsUtils } from 'fabric';

const controls = {
    borderColor: '#3b82f6',
    cornerColor: 'white',
    cornerStrokeColor: '#2563eb',
    cornerStyle: 'circle',
    transparentCorners: false,
    cornerSize: 10,
    lockRotation: true,
    lockScalingFlip: true,
    lockSkewingX: true,
    lockSkewingY: true,
    objectCaching: false,
};

// The polyline's two points stay ordered, even when an endpoint crosses the other.
class Arrow extends Polyline {
    _render(ctx) {
        super._render(ctx);
        const [start, end] = this.points;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.min(Math.hypot(dx, dy) * 0.65, 10 + this.strokeWidth * 2.5);
        ctx.save();
        ctx.translate(end.x - this.pathOffset.x, end.y - this.pathOffset.y);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath();
        ctx.moveTo(-length, -length * 0.55);
        ctx.lineTo(0, 0);
        ctx.lineTo(-length, length * 0.55);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = this.stroke;
        ctx.lineWidth = this.strokeWidth;
        ctx.stroke();
        ctx.restore();
    }
}

export function createObject(shape) {
    const { kind, x, y, color, lineWidth } = shape;
    let object;
    if (kind === 'arrow') {
        object = new Arrow([{ x, y }, { x: shape.ex, y: shape.ey }], {
            ...controls, stroke: color, strokeWidth: lineWidth, fill: null,
            hasBorders: false, padding: 8, perPixelTargetFind: true,
        });
        object.controls = controlsUtils.createPolyControls(2, { cursorStyle: 'crosshair' });
    } else if (kind === 'text') {
        object = new IText(shape.text, {
            ...controls, left: x, top: y, originX: 'left', originY: 'top',
            fill: color, fontSize: shape.fontSize, fontWeight: 'bold', fontFamily: 'sans-serif',
            hasControls: false, padding: 4, cursorColor: color,
        });
    } else {
        const strokeWidth = kind === 'rect' ? lineWidth : 0;
        object = new Rect({
            ...controls, left: x + shape.w / 2, top: y + shape.h / 2,
            width: shape.w, height: shape.h, fill: null,
            stroke: color || null, strokeWidth, strokeUniform: true,
        });
        object.setControlsVisibility({ mtr: false });
    }
    object.kind = kind;
    return object;
}

export function readShape(object) {
    const { kind, left, top, stroke: color, strokeWidth: lineWidth } = object;
    if (kind === 'arrow') {
        const [start, end] = object.points.map(point =>
            new Point(point).subtract(object.pathOffset).transform(object.calcTransformMatrix())
        );
        return { kind, x: start.x, y: start.y, ex: end.x, ey: end.y, color, lineWidth };
    }
    if (kind === 'text') {
        return { kind, x: left, y: top, text: object.text, fontSize: object.fontSize, color: object.fill };
    }
    const w = object.width * object.scaleX;
    const h = object.height * object.scaleY;
    const box = { kind, x: left - w / 2, y: top - h / 2, w, h };
    return kind === 'rect' ? { ...box, color, lineWidth } : box;
}

export function boxBetween(a, b) {
    return {
        x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y),
    };
}

export function brushPath(points) {
    const line = new Path2D();
    line.moveTo(points[0].x, points[0].y);
    for (const point of points) line.lineTo(point.x, point.y);
    return line;
}

function pixelatedImage(image, strength) {
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.floor(image.width / strength));
    small.height = Math.max(1, Math.floor(image.height / strength));
    small.getContext('2d').drawImage(image, 0, 0, small.width, small.height);
    return small;
}

export function paintBackground(ctx, image, frame, mosaics, spots, cache = new Map()) {
    ctx.save();
    ctx.drawImage(image, -frame.x, -frame.y);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.imageSmoothingEnabled = false;
    for (const { points, size, strength } of mosaics) {
        if (!cache.has(strength)) cache.set(strength, pixelatedImage(image, strength));
        const small = cache.get(strength);
        const pattern = ctx.createPattern(small, 'repeat');
        pattern.setTransform(new DOMMatrix().translate(-frame.x, -frame.y)
            .scale(image.width / small.width, image.height / small.height));
        ctx.strokeStyle = pattern;
        ctx.lineWidth = size;
        ctx.stroke(brushPath(points));
    }
    if (spots.length) {
        // Clip out each opening independently so overlaps also stay illuminated.
        for (const { x, y, w, h } of spots) {
            ctx.beginPath();
            ctx.rect(0, 0, frame.w, frame.h);
            ctx.rect(x, y, w, h);
            ctx.clip('evenodd');
        }
        ctx.fillStyle = 'rgba(0,0,0,.75)';
        ctx.fillRect(0, 0, frame.w, frame.h);
    }
    ctx.restore();
}

export function paintMask(ctx, frame, box, zoom) {
    const { x, y, w, h } = box;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, frame.w, frame.h);
    ctx.rect(x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([6 / zoom, 4 / zoom]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
}

// Thumbnails and downloads use the saved objects, independent of editor zoom and selection.
export async function renderStep(step, canvas, maxWidth = Infinity) {
    const { frame, mosaics, shapes } = step.current;
    const image = await createImageBitmap(step.file);
    try {
        const scale = Math.min(1, maxWidth / Math.max(frame.w, frame.h));
        canvas.width = Math.max(1, Math.round(frame.w * scale));
        canvas.height = Math.max(1, Math.round(frame.h * scale));
        const ctx = canvas.getContext('2d');
        ctx.scale(canvas.width / frame.w, canvas.height / frame.h);
        paintBackground(ctx, image, frame, mosaics, shapes.filter(s => s.kind === 'spotlight'));
        for (const shape of shapes) {
            if (shape.kind !== 'spotlight') createObject(shape).render(ctx);
        }
    } finally {
        image.close();
    }
}
