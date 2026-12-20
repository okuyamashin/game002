"""Install optional offline English recognition assets next to index.html.

Run python3 hex-pipe/setup_voice.py to regenerate the bundled files.
Both downloads are Apache-2.0, see https://github.com/ccoreilly/vosk-browser
and https://alphacephei.com/vosk/models (small US English, Alpha Cephei).
"""
import hashlib
from pathlib import Path
import tarfile
import tempfile
from urllib.request import urlretrieve
import zipfile


def download(folder, url, sha256):
    path = folder / url.split('/')[-1]
    print('Downloading', path.name)
    urlretrieve(url, path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha256:
        raise ValueError('Unexpected checksum for ' + path.name)
    return path


def unpack(library, model, folder):
    with tarfile.open(library) as bundle:
        (folder / 'vosk.js').write_bytes(bundle.extractfile('package/dist/vosk.js').read())
    # vosk-browser expects a gzipped tarball with a single root directory.
    with zipfile.ZipFile(model) as src, tarfile.open(folder / 'en-0.15.tar.gz', 'w:gz') as dest:
        for item in src.infolist():
            info = tarfile.TarInfo(item.filename)
            if item.is_dir():
                info.type = tarfile.DIRTYPE
                info.mode = 0o755
                dest.addfile(info)
                continue
            info.size = item.file_size
            with src.open(item) as data:
                dest.addfile(info, data)


def main():
    out = Path(__file__).resolve().parent / 'voice-assets'
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        folder = Path(tmp)
        library = download(folder, 'https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz',
                           'fd16fc7e64c935d7a79cf07c8f67d84232b6485376a59144af8a234979a9a4b4')
        model = download(folder, 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
                         '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498')
        unpack(library, model, folder)
        for name in ('en-0.15.tar.gz', 'vosk.js'):
            (folder / name).replace(out / name)


if __name__ == '__main__':
    main()
