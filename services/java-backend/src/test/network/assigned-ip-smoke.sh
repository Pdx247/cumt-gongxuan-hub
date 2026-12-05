#!/usr/bin/env bash
# 课程分配网段：172.17.167.0/24 至 172.17.186.0/24，测试需要 curl、jq 和 Linux iproute2。
# 在截图对应的客户端运行：ip netns exec gx-course-ergp bash assigned-ip-smoke.sh
# 在首轮测试的 KVM 主机上运行：bash assigned-ip-smoke.sh --first-round
set -euo pipefail

web_ip=172.17.167.20
java_ip=172.17.169.10
client_ip=172.17.171.2
client_prefix=30
client_gateway=172.17.171.1
web_url="http://${web_ip}:18081"
java_url="http://${java_ip}:13091"
first_round_url="http://${java_ip}:3091"
curl_args=(--silent --show-error --fail --noproxy '*' --connect-timeout 3 --max-time 12)

check_json() {
    local url=$1 filter=$2
    printf 'GET %s\n' "$url"
    curl "${curl_args[@]}" "$url" |
        jq -es "length == 1 and (.[0] | $filter)" >/dev/null || {
            printf 'FAIL %s\n' "$url" >&2
            return 1
        }
}

check_api() {
    local api=$1
    check_json "$api/health" '.ok == true and .engine == "spring-boot-java21" and (.bankCount | type == "number" and . > 0)'
    check_json "$api/banks" 'type == "array" and length > 0 and all(.[]; (.slug | type == "string" and length > 0))'
    check_json "$api/issues?page=1" '.page == 1 and (.items | type == "array") and (.total | type == "number" and . >= 0)'
}

check_client_route() {
    local target=$1
    printf 'route %s -> %s via %s\n' "$client_ip" "$target" "$client_gateway"
    ip -j -4 route get "$target" |
        jq -e --arg src "$client_ip" --arg via "$client_gateway" \
            'any(.[]; .prefsrc == $src and .gateway == $via)' >/dev/null || {
                printf 'FAIL 客户端到 %s 的路由与分配地址不符\n' "$target" >&2
                return 1
            }
}

case "${1:-}" in
    '')
        ip -j -4 address show |
            jq -e --arg src "$client_ip" --argjson bits "$client_prefix" \
                'any(.[].addr_info[]; .local == $src and .prefixlen == $bits)' >/dev/null || {
                    printf 'FAIL 当前网络命名空间缺少 %s/%s\n' "$client_ip" "$client_prefix" >&2
                    exit 1
                }
        check_client_route "$web_ip"
        check_client_route "$java_ip"
        curl_args+=(--interface "$client_ip")
        check_api "$web_url/api/ai"
        check_api "$java_url"
        ;;
    --first-round)
        check_api "$first_round_url"
        ;;
    *)
        printf 'Usage: bash %s [--first-round]\n' "$0" >&2
        exit 2
        ;;
esac
printf 'PASS\n'
