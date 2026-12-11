"""Shrink Lens audio (night polish 12-11). Originals are kept in tools/audio_src/ (gitignored for wav? no: small enough).
- long voice/music (LowPower playback, start latency irrelevant) -> mono MP3 at low bitrate
- loops stay WAV (MP3 encoder padding would click at every loop point), downsampled to 22.05 kHz mono
usage: py tools/compress_audio.py"""
import os, shutil, numpy as np, lameenc, miniaudio, wave
from scipy.signal import resample_poly
A = os.path.join(os.path.dirname(__file__), '..', 'Assets')
SRC = os.path.join(os.path.dirname(__file__), 'audio_src')
os.makedirs(SRC, exist_ok=True)

def load(path):
    d = miniaudio.decode_file(path, output_format=miniaudio.SampleFormat.FLOAT32)
    x = np.frombuffer(d.samples, dtype=np.float32).reshape(-1, d.nchannels).mean(1)
    return x, d.sample_rate

def keep(rel):
    dst = os.path.join(SRC, os.path.basename(rel))
    if not os.path.exists(dst): shutil.copy2(os.path.join(A, rel), dst)
    return dst

def to_mp3(rel, out_rel, kbps, sr=44100):
    x, r = load(keep(rel))
    if r != sr: x = resample_poly(x, sr, r)
    enc = lameenc.Encoder(); enc.set_bit_rate(kbps); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    open(os.path.join(A, out_rel), 'wb').write(enc.encode(pcm) + enc.flush())
    print('%-40s %6.2f MB -> %6.2f MB' % (rel, os.path.getsize(keep(rel)) / 1048576, os.path.getsize(os.path.join(A, out_rel)) / 1048576))

def to_wav22(rel):
    x, r = load(keep(rel))
    if r != 22050: x = resample_poly(x, 22050, r)
    w = wave.open(os.path.join(A, rel), 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(22050)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()); w.close()
    print('%-40s %6.2f MB -> %6.2f MB' % (rel, os.path.getsize(keep(rel)) / 1048576, os.path.getsize(os.path.join(A, rel)) / 1048576))

to_mp3('GeneratedSFX/music_dreamy_ambient.mp3', 'GeneratedSFX/music_dreamy_ambient_80k.mp3', 80)
to_mp3('GeneratedSFX/tutorial_intro.wav', 'GeneratedSFX/tutorial_intro.mp3', 64, 32000)
to_mp3('Intro/intro_voice.wav', 'Intro/intro_voice.mp3', 96)
for rel in ('GeneratedSFX/orb_hum.wav', 'GeneratedSFX/wp_reveal.wav', 'GeneratedSFX/dream_saved.wav', 'GeneratedSFX/dream_gather.wav'):
    to_wav22(rel)
