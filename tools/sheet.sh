#!/bin/sh
# sheet.sh out.png cols width in1 in2 ...  -> contact sheet
out=$1; cols=$2; w=$3; shift 3; n=$#; args=""; i=0; f=""
for p in "$@"; do args="$args -i $p"; f="$f[$i:v]scale=$w:-1,setsar=1[v$i];"; i=$((i+1)); done
l=""; j=0; for p in "$@"; do l="$l[v$j]"; j=$((j+1)); done
h=$(ffprobe -v error -select_streams v -show_entries stream=width,height -of csv=p=0 "$1" | tr -d '\r' | awk -F, -v w=$w '{print int(w*$2/$1)}')
lay=""; j=0; while [ $j -lt $n ]; do lay="$lay$((j%cols*w))_$((j/cols*h))|"; j=$((j+1)); done
ffmpeg -loglevel error -y $args -filter_complex "$f${l}xstack=inputs=$n:layout=${lay%|}:fill=black" -frames:v 1 "$out"
