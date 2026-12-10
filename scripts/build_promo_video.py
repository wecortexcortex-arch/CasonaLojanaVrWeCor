import array
import math
import os
import random
import subprocess
import wave

SR = 44100
DURATION = 32.0
N_SAMPLES = int(SR * DURATION)


def build_audio(wav_path: str):
    buf = [0.0] * N_SAMPLES

    # Warm lo-fi ambient progression: Cmaj7 -> Am7 -> Fmaj7 -> G6
    chords = [
        [261.63, 329.63, 392.00, 493.88],
        [220.00, 261.63, 329.63, 392.00],
        [174.61, 220.00, 261.63, 329.63],
        [196.00, 246.94, 293.66, 329.63],
    ]
    chord_len = 2.0
    samples_per_chord = int(SR * chord_len)

    for i in range(int(DURATION / chord_len)):
        c = chords[i % len(chords)]
        start = i * samples_per_chord
        end = min(N_SAMPLES, start + samples_per_chord)
        for j in range(start, end):
            st = (j - start) / SR
            env = (min(st / 0.15, 1.0) * math.exp(-st * 0.45)) * 0.35
            sig = 0.0
            for f in c:
                sig += 0.22 * math.sin(2.0 * math.pi * f * st)
                sig += 0.06 * math.sin(2.0 * math.pi * (f * 2.0) * st) * math.exp(-st * 1.5)
            buf[j] += sig * env

    # Soft pulse kick + warm pluck bass at 96 BPM (beat = 0.625s)
    beat = 0.625
    bass_roots = [130.81, 110.00, 87.31, 98.00]
    n_beats = int(DURATION / beat)
    for b in range(n_beats):
        start = int(b * beat * SR)
        chord_idx = int((b * beat) // chord_len) % len(bass_roots)
        if b % 2 == 0:
            k_len = min(int(0.18 * SR), N_SAMPLES - start)
            phase = 0.0
            for k in range(k_len):
                kt = k / SR
                freq = 110.0 * math.exp(-kt * 28.0) + 42.0
                phase += 2.0 * math.pi * freq / SR
                buf[start + k] += math.sin(phase) * math.exp(-kt * 16.0) * 0.28
        b_len = min(int(0.45 * SR), N_SAMPLES - start)
        bf = bass_roots[chord_idx]
        for k in range(b_len):
            bt = k / SR
            bass = (
                math.sin(2.0 * math.pi * bf * bt)
                + 0.3 * math.sin(2.0 * math.pi * bf * 2.0 * bt)
            ) * math.exp(-bt * 4.5)
            buf[start + k] += bass * 0.22

    # Transition whooshes
    rng = random.Random(42)
    for at_sec in [5.0, 10.2, 15.4, 20.6, 25.8]:
        start = int(at_sec * SR)
        length = min(int(0.55 * SR), N_SAMPLES - start)
        prev = 0.0
        for k in range(length):
            tt = k / max(1, length - 1)
            raw = rng.uniform(-1.0, 1.0)
            prev = 0.92 * prev + 0.08 * raw
            env = math.sin(math.pi * tt) ** 2
            buf[start + k] += prev * env * 0.55

    # UI Notification pops & QR cash-register chimes
    chime_events = [
        (6.0, (783.99, 1046.50)),
        (11.2, (880.00, 1318.51)),
        (16.5, (1046.50, 1567.98)),
        (21.8, (1174.66, 1760.00)),
        (27.0, (523.25, 659.25, 783.99, 1046.50)),
    ]
    for at_sec, freqs in chime_events:
        for idx, f in enumerate(freqs):
            start = int((at_sec + idx * 0.09) * SR)
            length = min(int(0.45 * SR), N_SAMPLES - start)
            for k in range(length):
                tt = k / SR
                tone = (
                    math.sin(2.0 * math.pi * f * tt)
                    + 0.25 * math.sin(2.0 * math.pi * f * 2.0 * tt)
                ) * math.exp(-tt * 7.5)
                buf[start + k] += tone * 0.22

    # Fade in/out & normalize
    fade_in = int(0.6 * SR)
    fade_out = int(1.5 * SR)
    for k in range(fade_in):
        buf[k] *= k / fade_in
    for k in range(fade_out):
        buf[N_SAMPLES - 1 - k] *= k / fade_out

    peak = max(abs(x) for x in buf) or 1.0
    scale = (0.85 * 32767.0) / peak
    pcm = array.array('h')
    for x in buf:
        v = int(max(-32767, min(32767, x * scale)))
        pcm.append(v)
        pcm.append(v)

    with wave.open(wav_path, 'wb') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def build_video():
    slides_dir = '/tmp/casona_video_slides'
    wav_path = os.path.join(slides_dir, 'soundtrack.wav')
    out_mp4 = os.path.join(os.getcwd(), 'docs', 'marketing', 'video_promo_web_viva_mcp.mp4')

    build_audio(wav_path)

    cmd = ['ffmpeg', '-y']
    for i in range(1, 7):
        cmd += ['-loop', '1', '-t', '6', '-i', os.path.join(slides_dir, f'slide_0{i}.png')]
    cmd += ['-i', wav_path]

    filters = []
    for i in range(6):
        filters.append(
            f"[{i}:v]scale=1344:756,zoompan=z='min(zoom+0.0005,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=180:s=1280x720:fps=30,format=yuv420p[v{i}]"
        )

    filters.append("[v0][v1]xfade=transition=fade:duration=0.8:offset=5.2[vx1]")
    filters.append("[vx1][v2]xfade=transition=slideleft:duration=0.8:offset=10.4[vx2]")
    filters.append("[vx2][v3]xfade=transition=fade:duration=0.8:offset=15.6[vx3]")
    filters.append("[vx3][v4]xfade=transition=slideleft:duration=0.8:offset=20.8[vx4]")
    filters.append("[vx4][v5]xfade=transition=fade:duration=0.8:offset=26.0[vout]")

    cmd += [
        '-filter_complex', ';'.join(filters),
        '-map', '[vout]',
        '-map', '6:a',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-preset', 'fast',
        '-crf', '22',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        '-movflags', '+faststart',
        out_mp4,
    ]

    subprocess.run(cmd, check=True)
    print(f'Created promo video successfully at {out_mp4}')


if __name__ == '__main__':
    build_video()
