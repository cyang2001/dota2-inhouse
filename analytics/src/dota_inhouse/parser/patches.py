"""Known server builds and the corresponding map families."""
import re


def version_from_build(build):
    # Steam game-file history bounds the verified builds for each release.
    if 6978 <= build < 6995:
        return '7.42'
    if 6995 <= build <= 6997:
        return '7.42a'
    return None


def map_family(version):
    match = re.fullmatch(r'(7\.41|7\.42)[a-z]?', version or '')
    return match[1] if match else None
