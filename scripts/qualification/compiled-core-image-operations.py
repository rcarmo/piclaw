"""Prepare a matched CLI image corpus and inspect both releases independently."""

import json
from pathlib import Path
from sys import argv
from tempfile import TemporaryDirectory
from subprocess import run

from PIL import Image, ImageChops, ImageCms, ImageDraw, ImageSequence, ImageStat


def prepare(root):
    root.mkdir()
    base = Image.new('RGBA', (240, 120), (0, 0, 0, 0))
    painter = ImageDraw.Draw(base)
    painter.rectangle((18, 12, 118, 107), fill=(240, 35, 18, 128))
    painter.rectangle((119, 12, 221, 107), fill=(38, 158, 215, 255))
    base.save(root / 'alpha.png')
    base.convert('RGB').save(root / 'rgb.png')
    Image.new('RGBA', (20, 15), (30, 240, 10, 200)).save(root / 'overlay.png')
    exif = Image.Exif()
    exif[274] = 6
    exif[270] = 'Piclaw fixture'
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    base.convert('RGB').save(root / 'profiled.jpg', exif=exif, icc_profile=icc, dpi=(144, 144), progressive=True)
    # Ordinary 24 MP camera geometry; keep the fixture small on disk.
    Image.new('RGB', (6000, 4000), (38, 158, 215)).save(root / 'camera.jpg', quality=85)
    red = Image.new('RGB', (32, 24), 'red')
    blue = Image.new('RGB', (32, 24), 'blue')
    for suffix in ('gif', 'webp', 'tiff'):
        red.save(root / f'paged.{suffix}', save_all=True, append_images=[blue], duration=[120, 180], loop=2)
    sheet = Image.new('RGB', (64, 24))
    sheet.paste(red)
    sheet.paste(blue, (32, 0))
    sheet.save(root / 'sheet.png')
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="1in" viewBox="0 0 200 100">'
           '<text x="8" y="60" font-size="36" font-family="sans-serif">{text}</text></svg>')
    scripts = [('latin', 'Olá'), ('cjk', '漢字'), ('cjk-alt', '中文'), ('arabic', 'العربية'), ('arabic-alt', 'الكلمات'),
               ('devanagari', 'कदम'), ('devanagari-alt', 'नगर'), ('thai', 'ภาษา'), ('thai-alt', 'สยาม'), ('mixed', 'Olá 漢字 العربية')]
    for name, text in scripts:
        (root / f'{name}.svg').write_text(svg.format(text=text), encoding='utf-8')
    cases = []

    def case(name, action=None, source='alpha.png', suffix='png', **args):
        request = dict(id=name, action=action or name, input=source, **args)
        if request['action'] not in ('info', 'metadata'):
            request['output'] = f'{name}.{suffix}' if request['action'] != 'frames' else name
        cases.append(request)

    case('info')
    case('camera-metadata', 'metadata', 'camera.jpg')
    case('camera-thumbnail', 'resize', 'camera.jpg', 'webp', width=320, height=320, strip_metadata=True)
    case('metadata', source='profiled.jpg')
    case('orientation', 'resize', 'profiled.jpg', width=100, height=100, strip_metadata=True)
    case('keep-profiles', 'convert', 'profiled.jpg', 'jpeg', strip_metadata=False)
    case('strip-profiles', 'convert', 'profiled.jpg', 'jpeg', strip_metadata=True)
    for fit in ('fill', 'contain', 'cover', 'inside', 'outside'):
        case(f'resize-{fit}', 'resize', width=64, height=64, fit=fit)
    case('crop', width=32, height=24, left=110, top=30)
    for kind in ('webp', 'avif', 'tiff'):
        case(f'convert-{kind}', 'convert', suffix=kind)
    case('optimize', quality=30)
    case('trim')
    case('rotate', angle=90)
    case('flip')
    case('blur', sigma=2)
    case('sharpen', sigma=1)
    case('composite', overlay='overlay.png', gravity='center')
    case('greyscale')
    case('modulate', brightness=1.2, saturation=0.8, hue=40)
    case('contrast', contrast=1.5)
    case('gamma', gamma=2.2)
    case('tint', tint_color='#1199ee')
    case('normalize')
    case('negate')
    case('clahe', clahe_width=32, clahe_height=24)
    case('threshold', threshold_value=128)
    case('median', median_size=3)
    case('extend', extend_left=6, extend_top=4, extend_right=1, extend_background='#22334488')
    case('extract-alpha', 'extract_channel', channel=3)
    case('remove_alpha')
    case('unflatten', source='rgb.png')
    case('text', text='Olá & café', text_size=20, text_color='#ffffff')
    for script, _ in scripts:
        case(f'svg-{script}', 'svg_render', f'{script}.svg', density=96)
    case('affine', affine_matrix=[1, 0.1, 0, 1])
    case('affine-identity', 'affine', affine_matrix=[1, 0, 0, 1])
    case('affine-turn', 'affine', affine_matrix=[0, -1, 1, 0])
    for kind in ('gif', 'webp', 'tiff'):
        case(f'frames-{kind}', 'frames', source=f'paged.{kind}')
        case(f'animated-{kind}', 'resize', f'paged.{kind}', kind, width=16, height=16)
    case('still-gif', 'convert', 'paged.gif', 'png', animated=False)
    case('spritesheet_to_gif', source='sheet.png', suffix='gif', frame_count=2, delay=[120, 180], loop=2)
    (root / 'cases.json').write_text(json.dumps(cases), encoding='utf-8')


def inspect_file(path):
    with TemporaryDirectory() as extra:
        decoded = path
        if path.suffix == '.avif':
            decoded = Path(extra) / 'avif.png'
            run(['avifdec', str(path), str(decoded)], check=True, capture_output=True)
        with Image.open(decoded) as image:
            frames = []
            for frame in ImageSequence.Iterator(image):
                rgba = frame.convert('RGBA')
                w, h = rgba.size
                frames.append(dict(size=[w, h], corner=rgba.getpixel((0, 0)), centre=rgba.getpixel((w//2, h//2)),
                                   alpha_extent=rgba.getchannel('A').getextrema(), bounds=rgba.getbbox(), delay=frame.info.get('duration')))
            return dict(format='AVIF' if path.suffix == '.avif' else image.format, frames=frames,
                        exif=bool(image.info.get('exif')), icc=bool(image.info.get('icc_profile')), loop=image.info.get('loop'))


def compare(root):
    variants = ('supported', 'portable')
    data = {variant: {row['id']: row for row in map(json.loads, (root / f'{variant}.ndjson').read_text().splitlines())}
            for variant in variants}
    regressions = []
    assert len(data['supported']) >= 40 and data['supported'].keys() == data['portable'].keys()
    for case, before in data['supported'].items():
        after = data['portable'][case]
        for variant, row in zip(variants, (before, after)):
            detail = row.get('details', {})
            try:
                if detail.get('output'):
                    row['decoded'] = [inspect_file(root / variant / detail['output'])]
                elif detail.get('outputDir'):
                    row['decoded'] = [inspect_file(path) for path in sorted((root / variant / detail['outputDir']).glob('*.png'))]
            except Exception as error:
                row['decode_error'] = str(error)
                regressions.append(f'{case}: {variant} output failed independent decoding')
        if not (before.get('thrown') or before.get('details', {}).get('error')) and (after.get('thrown') or after.get('details', {}).get('error')):
            regressions.append(f'{case}: supported operation rejected by candidate')
        if 'decoded' in before:
            def shape(row):
                return [(f['format'], [x['size'] for x in f['frames']], [x['delay'] for x in f['frames']], f['loop']) for f in row.get('decoded', [])]
            if case.startswith('frames-'):
                # The old tool inadvertently wrote the remaining frame stack
                # to each file. Exercise the documented one-frame-per-file contract.
                decoded = after.get('decoded', [])
                files = sorted(path.name for path in (root / 'portable' / case).glob('*.png'))
                if files != ['frame-0000.png', 'frame-0001.png'] or len(decoded) != 2 or any(
                    file['format'] != 'PNG' or len(file['frames']) != 1 or file['frames'][0]['size'] != [32, 24] or
                    file['frames'][0]['centre'][channel] < 235 for file, channel in zip(decoded, (0, 2))
                ):
                    regressions.append(f'{case}: expected distinct red/blue frame files with the original geometry')
            elif shape(before) != shape(after):
                regressions.append(f'{case}: format, dimensions, frame timing or loop changed')
            for old, new in zip(before['decoded'], after.get('decoded', [])):
                if case.startswith('svg-') and old['frames'][0]['bounds'] and not new['frames'][0]['bounds']:
                    regressions.append(f'{case}: text was dropped')
                if case == 'keep-profiles' and not (new['exif'] and new['icc']):
                    regressions.append(f'{case}: requested EXIF and ICC were not retained')
                if case == 'strip-profiles' and (new['exif'] or new['icc']):
                    regressions.append(f'{case}: requested profile removal did not occur')
        if case in ('info', 'metadata'):
            keys = ('width', 'height', 'format', 'channels', 'space', 'density', 'hasAlpha')
            keys += ('chromaSubsampling', 'isProgressive', 'hasProfile', 'icc', 'exif', 'xmp') if case == 'metadata' else ('sizeFormatted',)
            if any(before['details'].get(key) != after.get('details', {}).get(key) for key in keys):
                regressions.append(f'{case}: legacy metadata fields differ')
        if case == 'extend' and after.get('decoded'):
            if before['decoded'][0]['frames'][0] != after['decoded'][0]['frames'][0]:
                regressions.append('extend: padding changed source or border alpha')
        if case in ('gamma', 'greyscale', 'modulate', 'normalize', 'threshold', 'tint') and 'decoded' in before and 'decoded' in after:
            with Image.open(root / 'supported' / before['details']['output']) as first, Image.open(root / 'portable' / after['details']['output']) as second:
                delta = ImageChops.difference(first.convert('RGBA'), second.convert('RGBA'))
                after['mean_absolute_channel_delta'] = ImageStat.Stat(delta).mean
                # The replacement can round differently. Colour operations must
                # preserve opacity (or produce the matching binary mask for threshold).
                if max(after['mean_absolute_channel_delta'][:3]) > 8 or delta.getchannel('A').getextrema()[1] != 0:
                    regressions.append(f'{case}: material pixel or alpha difference')
        print(json.dumps({'id': case, 'supported': before, 'portable': after}))
    for script in ('cjk', 'arabic', 'devanagari', 'thai'):
        def equal_masks(variant):
            paths = [root / variant / f'svg-{script}{suffix}.png' for suffix in ('', '-alt')]
            if not all(path.exists() for path in paths):
                return False
            with Image.open(paths[0]) as first, Image.open(paths[1]) as second:
                return first.convert('RGBA').getchannel('A').tobytes() == second.convert('RGBA').getchannel('A').tobytes()
        if not equal_masks('supported') and equal_masks('portable'):
            regressions.append(f'svg-{script}: distinct words collapsed to the same missing-glyph mask')
    for msg in regressions:
        print(f'Regression: {msg}')
    if regressions:
        raise SystemExit(1)


if __name__ == '__main__':
    (prepare if argv[1] == 'prepare' else compare)(Path(argv[2]))
