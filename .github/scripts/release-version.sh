#!/bin/sh
# Release numbers from a tag: v1.4.0 or v1.4.0-rc.2.
#   version        1.4.0-rc.2 (images, API /health, launcher versionName)
#   version_code   launcher versionCode, always growing: 1.4.0-rc.1 < 1.4.0-rc.2 < 1.4.0 < 1.4.1
#   prerelease     true when the tag has a suffix (images then do not move "latest")
set -eu
tag=${1:?Usage: release-version.sh <tag>}
version=${tag#v}
echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$' || { echo "Tag $tag is not vMAJOR.MINOR.PATCH[-suffix]" >&2; exit 1; }
core=${version%%-*}
major=${core%%.*}; rest=${core#*.}; minor=${rest%%.*}; patch=${rest#*.}
[ "$minor" -lt 100 ] && [ "$patch" -lt 100 ] && [ "$major" -lt 2000 ] || { echo "Version $core is out of range (minor and patch below 100)" >&2; exit 1; }
if [ "$version" = "$core" ]; then
  prerelease=false
  step=99
else
  prerelease=true
  # The number at the end of the suffix (rc.2 -> 2), 1 if there is none; at most 98.
  step=$(echo "${version#*-}" | grep -Eo '[0-9]+$' || echo 1)
  [ "$step" -ge 1 ] && [ "$step" -le 98 ] || { echo "Pre-release number must be 1 to 98" >&2; exit 1; }
fi
code=$(( (major * 10000 + minor * 100 + patch) * 100 + step ))
echo "version=$version"
echo "version_code=$code"
echo "prerelease=$prerelease"
