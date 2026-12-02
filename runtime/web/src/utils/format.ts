function createFormatters() {
    return {
        weekday: new Intl.DateTimeFormat(undefined, { weekday: 'short' }),
        monthDay: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }),
        hourMinute: new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }),
        fullDateTime: new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }),
        number: new Intl.NumberFormat(undefined),
    };
}

let defaultFormatters: ReturnType<typeof createFormatters> | null = null;
let formatterLocale: string | null = null;
let formatterTimeZone: string | undefined;
let lastFormatterCheckMs = -Infinity;

function getFormatters() {
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    if (!defaultFormatters || Math.abs(now - lastFormatterCheckMs) > 10_000) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const loc = Intl.DateTimeFormat().resolvedOptions().locale;
        lastFormatterCheckMs = now;
        if (!defaultFormatters || loc !== formatterLocale || tz !== formatterTimeZone) {
            defaultFormatters = createFormatters();
            formatterLocale = loc;
            formatterTimeZone = tz;
        }
    }
    return defaultFormatters;
}

/** Format a timestamp as a human-readable relative or absolute time string. */
export function formatTime(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return timestamp;
    const diffMs = Date.now() - date.getTime();
    const diffSec = diffMs / 1000;
    const dayMs = 24 * 60 * 60 * 1000;

    if (diffMs < dayMs) {
        if (diffSec < 60) return 'just now';
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
        return `${Math.floor(diffSec / 3600)}h`;
    }

    const formatters = getFormatters();
    if (diffMs < 5 * dayMs) {
        const weekday = formatters.weekday.format(date);
        const time = formatters.hourMinute.format(date);
        return `${weekday} ${time}`;
    }

    const datePart = formatters.monthDay.format(date);
    const timePart = formatters.hourMinute.format(date);
    return `${datePart} ${timePart}`;
}

/** Format a number with locale-aware thousand separators. */
export function formatCount(value) {
    if (!Number.isFinite(value)) return '0';
    return getFormatters().number.format(Math.round(value));
}

/** Format a byte count as a human-readable file size (B/KB/MB). */
export function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

/** Format a timestamp as a full locale date-time string. */
export function formatTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return getFormatters().fullDateTime.format(date);
}
