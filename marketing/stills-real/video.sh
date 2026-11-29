#!/bin/sh
# usage: video.sh out.mp4 slide1.png slide2.png ...  — slow zoom on each composed slide + crossfade. No generated UI.
FF=/e/AI/Wan2GP/ffmpeg_bins/ffmpeg.exe; OUT=$1; shift; D=4; X=0.7; i=0; IN=""; F=""
for s in "$@"; do IN="$IN -loop 1 -t $D -i $s"
  F="$F[$i:v]scale=2160:2700,zoompan=z='1+0.04*on/($D*30)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=$((D*30)):s=1080x1350:fps=30,setsar=1[v$i];"; i=$((i+1)); done
prev=v0; off=$(echo "$D-$X" | bc -l 2>/dev/null || awk "BEGIN{print $D-$X}")
j=1; while [ $j -lt $i ]; do F="$F[$prev][v$j]xfade=transition=fade:duration=$X:offset=$(awk "BEGIN{print $j*($D-$X)}")[x$j];"; prev=x$j; j=$((j+1)); done
$FF -y -loglevel error $IN -filter_complex "${F%;}" -map "[$prev]" -c:v libx264 -crf 19 -pix_fmt yuv420p -movflags +faststart "$OUT"
