"""Gera os ícones PNG do app em icons/.

Uso: python ferramentas/gerar_icones.py   (precisa do Pillow)
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent.parent
PASTA = RAIZ / "icons"
TAMANHOS = {"icon-180.png": 180, "icon-192.png": 192, "icon-512.png": 512}
FONTES = [
    "C:/Windows/Fonts/segoeuib.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]
TOPO = (0x14, 0x8F, 0x84)
BASE = (0x0B, 0x5A, 0x54)


def fonte(tamanho):
    for caminho in FONTES:
        if Path(caminho).exists():
            return ImageFont.truetype(caminho, tamanho)
    return ImageFont.load_default(size=tamanho)


def desenhar(lado=1024):
    img = Image.new("RGB", (lado, lado))
    d = ImageDraw.Draw(img)
    for y in range(lado):
        t = y / (lado - 1)
        cor = tuple(round(a + (b - a) * t) for a, b in zip(TOPO, BASE))
        d.line([(0, y), (lado, y)], fill=cor)

    texto = "R$"
    f = fonte(int(lado * 0.36))
    caixa = d.textbbox((0, 0), texto, font=f)
    largura, altura = caixa[2] - caixa[0], caixa[3] - caixa[1]
    x = (lado - largura) / 2 - caixa[0]
    y = lado * 0.40 - altura / 2 - caixa[1]
    d.text((x, y), texto, font=f, fill="white")

    pontos = [(0.24, 0.80), (0.42, 0.70), (0.56, 0.75), (0.76, 0.62)]
    linha = [(px * lado, py * lado) for px, py in pontos]
    d.line(linha, fill=(255, 255, 255), width=int(lado * 0.04), joint="curve")
    raio = lado * 0.04
    cx, cy = linha[-1]
    d.ellipse([cx - raio, cy - raio, cx + raio, cy + raio], fill=(255, 255, 255))
    for px, py in linha[:1]:
        r = lado * 0.02
        d.ellipse([px - r, py - r, px + r, py + r], fill=(255, 255, 255))
    return img


def main():
    PASTA.mkdir(exist_ok=True)
    grande = desenhar()
    for nome, lado in TAMANHOS.items():
        grande.resize((lado, lado), Image.LANCZOS).save(PASTA / nome, optimize=True)
        print(f"gerado: icons/{nome} ({lado}x{lado})")


if __name__ == "__main__":
    main()
