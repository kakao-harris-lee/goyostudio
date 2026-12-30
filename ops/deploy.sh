#!/usr/bin/env bash
# 서버에서 돈다. .github/workflows/deploy.yml이 이미지를 실은 뒤 ssh로 넘긴다
# 쓰는 법: deploy.sh <저장소 폴더> <이미지> <커밋 SHA> <jobs|deploy>
set -euo pipefail

dir=$1 image=$2 sha=$3 profile=$4

case $profile in
  jobs | deploy) ;;
  *) echo "프로필은 jobs나 deploy여야 해요: $profile" >&2; exit 1 ;;
esac

cd "$dir"
compose() { docker compose --profile "$profile" "$@"; }

[ -f .env ] || { echo ".env가 없어요. DEPLOY_PATH가 서버의 저장소 폴더인지 확인하세요" >&2; exit 1; }
# 폴더 이름이 compose 프로젝트 이름이라, 다른 폴더에서 띄우면 빈 DB 볼륨이 새로 생긴다
[ -n "$(compose ps -aq app)" ] || { echo "이 폴더에서 띄운 app이 없어요. 첫 배포는 README의 절차로 직접 하고 DEPLOY_PATH를 확인하세요" >&2; exit 1; }
docker image inspect "$image" > /dev/null

set_image() {
  if grep -q '^GOYO_IMAGE=' .env; then
    sed -i "s|^GOYO_IMAGE=.*|GOYO_IMAGE=$1|" .env
  else
    printf 'GOYO_IMAGE=%s\n' "$1" >> .env
  fi
}

previous=$(sed -n 's/^GOYO_IMAGE=//p' .env | tail -1)
old_head=$(git rev-parse HEAD)

git fetch --quiet origin "$sha"
git checkout --quiet --detach "$sha"
set_image "$image"

if ! compose up -d --no-build --wait; then
  compose ps || true
  compose logs --tail 40 app jobs || true
  if [ "$previous" != "$image" ]; then
    echo "새 이미지가 뜨지 않아 이전 상태(${previous:-서버에서 빌드한 이미지}, ${old_head:0:7})로 되돌려요" >&2
    git checkout --quiet --detach "$old_head"
    set_image "$previous"
    # 새 이미지가 스키마를 이미 올렸으면 옛 이미지는 뜨지 않는다. README 「스키마를 바꿀 때」의 복원 절차를 따른다
    compose up -d --no-build --wait || echo "이전 이미지도 뜨지 않았어요. README 「스키마를 바꿀 때」의 되돌리기를 보세요" >&2
    compose ps || true
  fi
  exit 1
fi

running=$(docker inspect --format '{{.Config.Image}}' "$(compose ps -q app)")
[ "$running" = "$image" ] || { echo "app이 $image가 아니라 $running으로 떠 있어요" >&2; exit 1; }

if [ "$profile" = deploy ] && ! git diff --quiet "$old_head" "$sha" -- Caddyfile; then
  compose restart proxy
fi

# 되돌릴 때 쓸 직전 이미지 하나만 남기고 그 전 것은 지운다
docker image ls --format '{{.Repository}}:{{.Tag}}' "${image%%:*}" \
  | grep -vxF -e "$image" -e "$previous" | xargs -r docker image rm || true

compose ps
echo "배포했어요: $image (이전: ${previous:-서버에서 빌드한 이미지})"
