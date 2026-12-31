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
# 어디서 끝나든 워크플로가 보낸 값 파일은 남기지 않는다
trap 'rm -f .env.deploy .env.new' EXIT
# --progress quiet: 공개 저장소의 Actions 로그에 폴더 이름이 든 컨테이너 이름을 싣지 않는다
compose() { docker compose --progress quiet --profile "$profile" "$@"; }

[ -f .env ] || { echo ".env가 없어요. DEPLOY_PATH가 서버의 저장소 폴더인지 확인하세요" >&2; exit 1; }
# 폴더 이름이 compose 프로젝트 이름이라, 다른 폴더에서 띄우면 서비스가 하나 더 뜬다
[ -n "$(compose ps -aq app)" ] || { echo "이 폴더에서 띄운 app이 없어요. 첫 배포는 README의 절차로 직접 하고 DEPLOY_PATH를 확인하세요" >&2; exit 1; }
[ "$(compose ps -aq app | wc -l)" = 1 ] || { echo "app 컨테이너가 여러 개예요. 끝난 docker compose run 컨테이너를 지우고 다시 실행하세요" >&2; exit 1; }
docker image inspect "$image" > /dev/null

set_image() {
  if grep -q '^GOYO_IMAGE=' .env; then
    sed -i "s|^GOYO_IMAGE=.*|GOYO_IMAGE=$1|" .env
  else
    [ -z "$(tail -c1 .env)" ] || echo >> .env
    printf 'GOYO_IMAGE=%s\n' "$1" >> .env
  fi
}
app_state() { docker inspect --format "$1" "$(compose ps -aq app)"; }
# 컨테이너 로그도 Actions 로그에 싣지 않는다
status() { compose ps -a --format '{{.Service}} {{.Image}} {{.Status}}' || true; }

# 워크플로가 보낸 Supabase 값을 .env에 넣는다. 되돌릴 때 쓰려고 바꾸기 전 .env를 남겨 둔다
cp -p .env .env.rollback
if [ -f .env.deploy ]; then
  keys=$(sed -n 's/^\([A-Z_]*\)=.*/\1/p' .env.deploy | paste -sd'|')
  { grep -vE "^($keys)=" .env || true; cat .env.deploy; } > .env.new
  chmod 600 .env.new
  mv .env.new .env
  rm -f .env.deploy
fi

previous=$(sed -n 's/^GOYO_IMAGE=//p' .env | tail -1)
was_running=$(app_state '{{.Config.Image}}')
case $was_running in *:*) ;; ?*) was_running=$was_running:latest ;; esac
old_head=$(git rev-parse HEAD)

git fetch --quiet origin "$sha"
git checkout --quiet --detach "$sha"
set_image "$image"

if ! compose up -d --no-build --wait --wait-timeout 180; then
  status
  echo "자세한 로그는 서버에서 docker compose --profile $profile logs로 보세요" >&2
  if [ "$(app_state '{{.Config.Image}} {{.State.Health.Status}}')" = "$image healthy" ]; then
    echo "app은 새 이미지로 떴어요. 다른 서비스(jobs 등)가 healthy가 아니라 실패로 끝내고, 되돌리지 않아요" >&2
  elif [ -n "$(git diff --diff-filter=A --name-only "$old_head" "$sha" -- supabase/migrations)" ]; then
    # 스키마가 이미 올라갔을 수 있고, 그러면 옛 이미지는 뜨지 않는다
    echo "이번 배포가 스키마를 올려 자동으로 되돌리지 않아요. 서버의 .env와 커밋은 새 것 그대로예요. README 「GitHub Actions로 배포하기」의 되돌리기를 따르세요" >&2
  elif [ "$previous" != "$image" ] || ! cmp -s .env .env.rollback; then
    echo "새 이미지가 뜨지 않아 이전 상태(${previous:-서버에서 빌드한 이미지}, ${old_head:0:7})로 되돌려요" >&2
    git checkout --quiet --detach "$old_head"
    cp -p .env.rollback .env
    compose up -d --no-build --wait --wait-timeout 180 || echo "이전 이미지도 뜨지 않았어요" >&2
    status
  fi
  exit 1
fi

running=$(app_state '{{.Config.Image}}')
[ "$running" = "$image" ] || { echo "app이 $image가 아니라 $running으로 떠 있어요" >&2; exit 1; }

if [ "$profile" = deploy ] && ! git diff --quiet "$old_head" "$sha" -- Caddyfile; then
  compose restart proxy
fi

# 되돌릴 때 쓸, 방금까지 돌던 이미지 하나만 남기고 그 전 것은 지운다. 같은 이미지를 다시 배포했으면 지우지 않는다
if [ -n "$was_running" ] && [ "$was_running" != "$image" ]; then
  docker image ls --format '{{.Repository}}:{{.Tag}}' "${image%%:*}" \
    | grep -vxF -e "$image" -e "$was_running" | xargs -r docker image rm || true
fi

rm -f .env.rollback
status
echo "배포했어요: $image (이전: ${was_running:-없음})"
