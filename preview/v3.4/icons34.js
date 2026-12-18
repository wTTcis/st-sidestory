function motif34(t) {
 const id=String(t.id||t.title||'')
 const demo=/^v3story([0-5])$/.exec(id)
 let h=2166136261
 for(const c of id) h=Math.imul(h^c.codePointAt(0),16777619)
 const rot=(d,n,x=16,y=16)=>Array.from({length:n},(_,i)=>'<path transform="rotate('+i*360/n+' '+x+' '+y+')" d="'+d+'"/>').join('')
 const circle=(r,x=16,y=16)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>'
 const petal=rot('M20 9C14 4 23 0 21 9',5,20,10)
 const motifs=[
 // Flowering branch, moon, bamboo, letter, sail, umbrella
 petal+'<path d="M18 14Q13 21 5 29M12 22Q14 13 6 10Q5 17 12 22M12 22Q18 17 26 21Q20 27 12 22"/>',
 'M16 3A13 13 0 1 0 29 18A11 11 0 0 1 16 3ZM24 5Q24 10 20 10Q24 10 24 15Q24 10 28 10Q24 10 24 5Z',
 'M9 29L15 4M9 20L13 21M11 11L15 12M13 15Q19 6 28 6Q23 13 13 15Q22 15 25 26Q18 23 13 15M10 23Q3 19 4 10Q9 13 10 23',
 'M3 7H29V25H3ZM3 7L16 17L29 7M3 25L12 14M29 25L20 14',
 'M4 22H28L23 27H9ZM15 4L5 19H15ZM18 8Q24 13 26 19H18Z',
 'M3 17A13 12 0 0 1 29 17Q25 13 21 17Q16 13 11 17Q7 13 3 17ZM16 3V5M11 17Q11 9 16 5Q21 9 21 17M16 16V26A3 3 0 0 1 10 26',
 // Constellation, sun, orbital
 circle(2,5,20)+circle(2,12,8)+circle(2,21,15)+circle(2,27,5)+'<path d="M6 18L11 10M14 9L19 14M22 13L26 7M22 21V29M18 25H26"/>',
 circle(7)+rot('M16 3V6',8),
 circle(9)+'<ellipse cx="16" cy="16" rx="15" ry="5" transform="rotate(-38 16 16)"/>',
 // Ginkgo, camellia, wheat
 'M16 29V22Q14 17 4 16Q2 6 13 4L16 10L19 4Q30 6 28 16Q18 17 16 22M16 22Q14 14 9 10M16 22Q18 14 23 10',
 rot('M14 12C8 1 24 1 18 12',6)+circle(3),
 'M16 29V11M16 11Q10 8 16 3Q22 8 16 11M16 18Q8 18 8 9Q16 10 16 18Q24 18 24 9Q16 10 16 18M16 25Q8 25 8 17Q16 18 16 25Q24 25 24 17Q16 18 16 25',
 // Mountain, clouds, water, snow
 circle(3,21,7)+'<path d="M3 25L12 8L21 25ZM18 19L23 13L29 25H21M9 14L12 16L15 14"/>',
 'M7 21A5 5 0 0 1 9 11A8 8 0 0 1 24 13A4 4 0 0 1 24 21H14A3 3 0 1 1 17 18M8 26H22',
 'M3 10Q9 5 16 10T29 10M3 17Q9 12 16 17T29 17M3 24Q9 19 16 24T29 24',
 rot('M16 3V16M12 6L16 10L20 6',6),
 // Bird, butterfly, fish, crane
 'M3 9Q14 9 17 17Q20 8 29 6Q23 11 21 19L13 26L15 20Q11 13 3 9Z',
 'M16 14C-4-8 4 20 11 17C-1 26 15 31 16 19C17 31 33 26 21 17C28 20 36-8 16 14V19M13 5L16 12L19 5',
 circle(1,10,15)+'<path d="M3 16Q11 4 22 16Q11 28 3 16ZM22 16L29 10L28 16L29 22ZM13 10L17 7L19 13"/>',
 'M3 20L12 15L10 4L19 14L28 9L24 17L18 21L13 28L14 21ZM12 15L18 21L19 14',
 // Quill, folding fan, lantern
 'M5 28L22 10M10 23Q7 7 27 4Q27 12 22 15H18L21 17Q17 23 10 23Z',
 'M3 13Q16 -2 29 13L19 24H13ZM8 9L15 24M16 6V24M24 9L17 24M14 28H18',
 'M11 5H21V8H11ZM11 8C1 8 1 22 11 22H21C31 22 31 8 21 8M13 8Q8 15 13 22M19 8Q24 15 19 22M11 22V25H21V22M16 25V29',
 // Ornament, diamond, rings, star
 rot('M16 16Q3 10 16 3Q29 10 16 16',4),
 'M16 3L27 16L16 29L5 16ZM16 10L21 16L16 22L11 16Z',
 circle(8,11,12)+circle(8,21,12)+circle(8,16,21),
 'M16 3Q17 15 29 16Q17 17 16 29Q15 17 3 16Q15 15 16 3Z'
 ]
 const item=motifs[demo?Number(demo[1]):(h>>>0)%motifs.length]
 return '<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">'+(item.startsWith('<')?item:'<path d="'+item+'"/>')+'</svg>'
}
