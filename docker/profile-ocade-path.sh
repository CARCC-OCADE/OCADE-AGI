# shellcheck shell=sh
# Installed as /etc/profile.d/ocade.sh. Debian's /etc/profile resets PATH for
# every login shell (`bash -l`, `docker exec <c> bash -l`, ssh, the terminal
# tool's background `bash -lic`), dropping the image's ENV PATH dirs, so bare
# `ocade` exits 127 there. Put them back in the ENV PATH order; dirs a login
# PATH already lists keep their position.
for __ocade_p in /opt/data/.local/bin /opt/ocade/.venv/bin /opt/ocade/bin; do
    case ":$PATH:" in
        *":$__ocade_p:"*) ;;
        *) PATH="$__ocade_p:$PATH" ;;
    esac
done
unset __ocade_p
export PATH
