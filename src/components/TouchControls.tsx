import { useEffect, useState } from 'react';
import { STICK_RADIUS, type Controls, type Thumb } from '../lib/session';

interface Props {
    controls: Controls;
    special: string;
    /** Seconds until the special is ready, 0 when it is. */
    cooldown: number;
}

/** Touch sticks that appear wherever a thumb lands: the left half walks, the right half aims and
 * fires. A thumb landing on a half replaces a stick whose lift was never reported. */
export default function TouchControls({ controls, special, cooldown }: Props) {
    const [sticks, setSticks] = useState<{ move: Thumb | null; aim: Thumb | null }>({ move: null, aim: null });

    useEffect(() => {
        // The session lets go of the controls when the page loses focus; the drawn sticks follow.
        const clear = () => setSticks({ move: null, aim: null });
        window.addEventListener('blur', clear);
        document.addEventListener('visibilitychange', clear);

        return () => {
            window.removeEventListener('blur', clear);
            document.removeEventListener('visibilitychange', clear);
        };
    }, []);

    // The controls hold the thumbs. Two thumbs moving report in the same task, before React re-renders,
    // so reading the drawn sticks instead would undo the first thumb's move.
    function update(next: { move: Thumb | null; aim: Thumb | null }) {
        controls.move = next.move;
        controls.aim = next.aim;
        setSticks(next);
    }

    function onDown(event: React.PointerEvent<HTMLDivElement>) {
        if (event.pointerType !== 'touch') {
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const thumb = { id: event.pointerId, originX: event.clientX, originY: event.clientY, dx: 0, dy: 0 };
        const current = { move: controls.move, aim: controls.aim };
        update(event.clientX < window.innerWidth / 2 ? { ...current, move: thumb } : { ...current, aim: thumb });
    }

    function onMove(event: React.PointerEvent<HTMLDivElement>) {
        const moved = (thumb: Thumb | null) =>
            thumb?.id === event.pointerId
                ? { ...thumb, dx: event.clientX - thumb.originX, dy: event.clientY - thumb.originY }
                : thumb;
        if (controls.move?.id === event.pointerId || controls.aim?.id === event.pointerId) {
            update({ move: moved(controls.move), aim: moved(controls.aim) });
        }
    }

    function onUp(event: React.PointerEvent<HTMLDivElement>) {
        update({
            move: controls.move?.id === event.pointerId ? null : controls.move,
            aim: controls.aim?.id === event.pointerId ? null : controls.aim,
        });
    }

    return (
        <>
            <div
                className="absolute inset-0"
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
            >
                {[sticks.move, sticks.aim].map((thumb, index) => thumb && <Stick key={index} thumb={thumb} />)}
            </div>
            <button
                type="button"
                className={`absolute right-5 h-16 w-16 rounded-full border-2 text-xs font-semibold ${
                    cooldown ? 'border-slate-600 text-slate-500' : 'border-violet-300 bg-violet-500/30 text-violet-100'
                }`}
                style={{ bottom: 'calc(env(safe-area-inset-bottom) + 6rem)' }}
                onPointerDown={() => (controls.special = true)}
                onPointerUp={() => (controls.special = false)}
                onPointerCancel={() => (controls.special = false)}
                aria-label={special}
            >
                {cooldown ? Math.ceil(cooldown) : 'Special'}
            </button>
        </>
    );
}

function Stick({ thumb }: { thumb: Thumb }) {
    const reach = Math.hypot(thumb.dx, thumb.dy);
    const scale = reach > STICK_RADIUS ? STICK_RADIUS / reach : 1;

    return (
        <div
            className="pointer-events-none absolute rounded-full border-2 border-white/30 bg-white/5"
            style={{
                left: thumb.originX - STICK_RADIUS,
                top: thumb.originY - STICK_RADIUS,
                width: STICK_RADIUS * 2,
                height: STICK_RADIUS * 2,
            }}
        >
            <div
                className="absolute h-10 w-10 rounded-full bg-white/40"
                style={{ left: STICK_RADIUS - 20 + thumb.dx * scale, top: STICK_RADIUS - 20 + thumb.dy * scale }}
            />
        </div>
    );
}
