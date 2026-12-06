import re, sys
src = sys.argv[1]; out = sys.argv[2]
html = open(src + '/shell.html', encoding='utf-8').read()
js = '\n'.join(open(f'{src}/{f}', encoding='utf-8').read() for f in ['tags.js', 'core.js', 'library.js', 'player.js', 'ui.js'])
js = js.replace("if (typeof module !== 'undefined') module.exports = Tags;", '')
NAV = [('home', 'home', '首頁'), ('stats', 'bar_chart', '記錄'), ('songs', 'music_note', '歌曲'), ('albums', 'album', '專輯'), ('artists', 'artist', '歌手'), ('genres', 'genres', '類型'), ('folders', 'folder', '資料夾'), ('playlists', 'library_music', '清單')]
nav = ''.join(f'<a class="nav" href="#{r}" data-r="{r}" draggable="false" title="{n}"><span class="i">{i}</span><span class="lb">{n}</span></a>' for r, i, n in NAV)
html = html.replace('__NAV__', nav).replace('__PP__', '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pa" fill="currentColor" d="M8,5L13.5,8.5L13.5,15.5L8,19Z"/><path class="pb" fill="currentColor" d="M13.5,8.5L19,12L19,12L13.5,15.5Z"/></svg>')
html = html.replace('__JS__', js.replace('</script', '<\\/script'))
# 收集用到的圖示名稱，給 Google Fonts 的 icon_names 子集
cands = set(re.findall(r"""class="i[^"]*">([a-z_0-9]+)<""", html))
cands |= set(re.findall(r"""['"`]([a-z][a-z0-9]*(?:_[a-z0-9]+)+|[a-z]{3,})['"`]""", js))
known = set('''download replay speed thumb_up grid_view bar_chart menu chevron_left pause home dock_to_left animation blur_on equalizer swipe add add_to_queue album arrow_back arrow_downward arrow_upward artist audio_file bedtime check chevron_right clear_all close create_new_folder delete drag_indicator edit favorite folder folder_open genres graphic_eq heart_minus history keyboard keyboard_arrow_down last_page library_add library_music link link_off lyrics more_vert music_note palette play_arrow playlist_add playlist_remove queue_music queue_play_next refresh repeat repeat_one schedule search search_off settings shuffle skip_next skip_previous swap_horiz sync trending_up tune volume_down volume_off volume_up'''.split())
icons = sorted(known)
missing = sorted(c for c in cands if c not in known and re.fullmatch(r'[a-z_]+', c) and '_' in c)
html = html.replace('__ICONS__', ','.join(icons))
open(out, 'w', encoding='utf-8').write(html)
print('ok', len(html), 'bytes; icons', len(icons))
