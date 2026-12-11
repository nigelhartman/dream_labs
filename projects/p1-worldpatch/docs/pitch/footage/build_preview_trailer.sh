#!/bin/bash
# Rough fallback trailer from Lens Studio Preview captures (12-11 night). Real device footage replaces this in CapCut.
set -e
cd "$(dirname "$0")"
F=/System/Library/Fonts/Supplemental/Futura.ttc
BG=0x141235
CREAM=0xF7EBD8
LAV=0xC9B3EA
MUSIC=../../../Assets/GeneratedSFX/music_dreamy_ambient.mp3
enc="-r 30 -c:v libx264 -crf 19 -pix_fmt yuv420p -an"
card() { # out dur big small
  python3 mk_text.py card "$1.png" "$3" "$4"
  ffmpeg -v error -y -loop 1 -t $2 -i "$1.png" -vf "fade=t=in:st=0:d=0.6,fade=t=out:st=$(echo "$2-0.6" | bc):d=0.6" $enc "$1"
  rm "$1.png"
}
clip() { # out in ss to speed label
  python3 mk_text.py label "$1.png" "$6"
  ffmpeg -v error -y -ss $3 -to $4 -i "$2" -i "$1.png" -filter_complex "[0:v]setpts=PTS/$5,scale=-2:1000,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=$BG[b];[b][1:v]overlay=0:0" $enc "$1"
  rm "$1.png"
}
card s0.mp4 4 'Dream Labs' 'Look up. Dream out loud.'
clip s1.mp4 preview_intro.mp4 1 31 1.4 'Remix reality'
clip s2.mp4 preview_dream.mp4 0.5 11 1 'Say it.'
clip s3.mp4 preview_dream.mp4 11 25 4 'Touch it.'
clip s4.mp4 preview_dream.mp4 25 41 1 'Step into it.'
card s5.mp4 5 'Dream Labs' 'Leave a dream where it matters.'
# crossfades
ffmpeg -v error -y -i s0.mp4 -i s1.mp4 -i s2.mp4 -i s3.mp4 -i s4.mp4 -i s5.mp4 -filter_complex "
[0][1]xfade=transition=fade:duration=0.6:offset=3.4[a];
[a][2]xfade=transition=fade:duration=0.5:offset=$(echo "3.4+30/1.4-0.5" | bc -l)[b];
[b][3]xfade=transition=fade:duration=0.4:offset=$(echo "3.4+30/1.4-0.5+10.5-0.4" | bc -l)[c];
[c][4]xfade=transition=fade:duration=0.4:offset=$(echo "3.4+30/1.4-0.5+10.5-0.4+3.5-0.4" | bc -l)[d];
[d][5]xfade=transition=fade:duration=0.8:offset=$(echo "3.4+30/1.4-0.5+10.5-0.4+3.5-0.4+16-0.8" | bc -l)[v]" -map "[v]" $enc video.mp4
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 video.mp4)
ffmpeg -v error -y -i video.mp4 -i "$MUSIC" -filter_complex "[1:a]atrim=0:$D,afade=t=in:d=1.5,afade=t=out:st=$(echo "$D-3" | bc):d=3,volume=0.9[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart dream_labs_preview_trailer.mp4
rm s?.mp4 video.mp4
echo "done: $D s"
